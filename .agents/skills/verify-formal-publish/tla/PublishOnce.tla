---------------------------- MODULE PublishOnce ----------------------------
(***************************************************************************)
(* One channel, one local date, the scheduled notify path:                 *)
(*   dispatchStoryNotifications  (apps/web/worker/notify/index.ts)         *)
(* Each Run is one call of it: an ingest run, a forced run, or the         *)
(* Workflow retry of the "notify" step (safeStep rethrowErrors: true       *)
(* reruns the whole dispatch). Runs may overlap in any order and may die   *)
(* between any two steps. Every D1 statement is one step; every send is    *)
(* one step whose outcome the environment picks.                           *)
(*                                                                         *)
(* Keys of the notifications table (channel fixed):                        *)
(*   "digest" = digest:<date>        (digestKey)                           *)
(*   "top"    = digest:<date>:top    (highlightKey)                        *)
(*   "X"      = the day card's top story id, also a trending candidate     *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Runs,        \* run ids, e.g. {1, 2, 3}
          Overlap,     \* TRUE: a run may start while another is mid-dispatch
          Crashes,     \* TRUE: a run may stop between any two steps
          Broken       \* "none" or the name of one seeded bug (see bin/check)

MaxAttempts == 3       \* NOTIFY_MAX_ATTEMPTS
Keys == {"digest", "top", "X"}
NoRow == [st |-> "none", att |-> 0]

\* SendResult["status"]; "unknown" is split by whether the post landed.
DigestOutcomes == {"sent", "rejected", "deferred", "unknownPosted", "unknownLost"}
StoryOutcomes  == DigestOutcomes \cup {"withheld"}
Posts(o) == o \in {"sent", "unknownPosted"}
IsUnknown(o) == o \in {"unknownPosted", "unknownLost"}

\* ROW_STATUS in recordDelivery.
RowStatus(o) ==
  CASE o = "sent" -> "sent"
    [] IsUnknown(o) -> IF Broken = "unknown_as_failed" THEN "failed" ELSE "ambiguous"
    [] OTHER -> "failed"

\* POSTED_STATUSES in posted-events.ts, and the status list in buildTrendingQuery.
PostedStatuses == {"sent", "ambiguous", "sending"}

VARIABLES
  row,          \* notifications rows: [Keys -> [st, att]]
  posted,       \* posts that reached the channel, per key
  storyPosts,   \* standalone posts of story X (highlight or trending)
  hlThenTrend,  \* a trending post of X landed after a highlight post of X
  trendThenHl,  \* a highlight post of X landed after a trending post of X
  digestItems,  \* notify_digest_items holds X for this date
  pc,           \* per-run program counter
  existing,     \* per-run copy of the digest row read at loop start
  res,          \* per-run outcome of its last send
  budgetSpent,  \* per-run: a send was deferred
  dSent         \* per-run: digestReason = "sent" (or the broken trigger)

vars == <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, pc,
          existing, res, budgetSpent, dSent>>

Labels == {"idle", "dRead", "dClaim", "dSend", "dRecord", "dItems",
           "hGate", "hClaim", "hSend", "hRecord",
           "tQuery", "tPosted", "tClaim", "tSend", "tRecord", "done"}

TypeOK ==
  /\ row \in [Keys -> [st : {"none", "sending", "sent", "failed", "ambiguous", "skipped"},
                       att : 0..10]]
  /\ pc \in [Runs -> Labels]

Init ==
  /\ row = [k \in Keys |-> NoRow]
  /\ posted = [k \in Keys |-> 0]
  /\ storyPosts = 0
  /\ hlThenTrend = FALSE
  /\ trendThenHl = FALSE
  /\ digestItems = FALSE
  /\ pc = [r \in Runs |-> "idle"]
  /\ existing = [r \in Runs |-> NoRow]
  /\ res = [r \in Runs |-> "rejected"]
  /\ budgetSpent = [r \in Runs |-> FALSE]
  /\ dSent = [r \in Runs |-> FALSE]

Goto(r, l) == pc' = [pc EXCEPT ![r] = l]

\* claimDelivery: INSERT ... 'sending' ON CONFLICT DO UPDATE
\*   WHERE status = 'failed' AND attempts < NOTIFY_MAX_ATTEMPTS. One statement.
CanClaim(k) ==
  \/ row[k].st = "none"
  \/ row[k].st = "failed" /\ row[k].att < MaxAttempts
  \/ Broken = "claim_reclaims_sending" /\ row[k].st = "sending"
Claim(k) == row' = [row EXCEPT ![k].st = "sending"]

\* recordDelivery: deferred keeps attempts; every other outcome bumps them.
Record(k, o) ==
  row' = [row EXCEPT ![k] =
            IF o = "deferred" THEN [st |-> "failed", att |-> row[k].att]
            ELSE [st |-> RowStatus(o), att |-> row[k].att + 1]]

\* classifyDigestSkip (past DIGEST_LOCAL_HOUR): null only for no row or a
\* retryable failed row.
DigestSkip(e) == ~(e.st = "none" \/ (e.st = "failed" /\ e.att < MaxAttempts))

Start(r) ==
  /\ pc[r] = "idle"
  /\ Overlap \/ \A q \in Runs : pc[q] \in {"idle", "done"}
  /\ Goto(r, "dRead")
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing,
                 res, budgetSpent, dSent>>

\* readDigestNotificationRow, then classifyDigestSkip and loadDigest (which
\* may find no snapshot). The read row is kept for recentDigest.
DRead(r) ==
  /\ pc[r] = "dRead"
  /\ existing' = [existing EXCEPT ![r] = row["digest"]]
  /\ \/ /\ ~DigestSkip(row["digest"])
        /\ Goto(r, "dClaim")
     \/ Goto(r, "hGate")   \* skip, or loadDigest returned a reason string
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, res,
                 budgetSpent, dSent>>

DClaim(r) ==
  /\ pc[r] = "dClaim"
  /\ IF CanClaim("digest")
       THEN Claim("digest") /\ Goto(r, "dSend")
       ELSE UNCHANGED row /\ Goto(r, "hGate")   \* "outcome_unknown"
  /\ UNCHANGED <<posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing, res,
                 budgetSpent, dSent>>

DSend(r) ==
  /\ pc[r] = "dSend"
  /\ \E o \in DigestOutcomes :
       /\ res' = [res EXCEPT ![r] = o]
       /\ posted' = [posted EXCEPT !["digest"] = @ + (IF Posts(o) THEN 1 ELSE 0)]
       /\ budgetSpent' = [budgetSpent EXCEPT ![r] = (o = "deferred")]
       /\ dSent' = [dSent EXCEPT ![r] =
                      o = "sent" \/ (Broken = "highlight_after_unknown" /\ IsUnknown(o))]
  /\ Goto(r, "dRecord")
  /\ UNCHANGED <<row, storyPosts, hlThenTrend, trendThenHl, digestItems, existing>>

DRecord(r) ==
  /\ pc[r] = "dRecord"
  /\ Record("digest", res[r])
  /\ Goto(r, "dItems")
  /\ UNCHANGED <<posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing, res,
                 budgetSpent, dSent>>

\* recordDigestItems, only after a sent or unknown digest.
DItems(r) ==
  /\ pc[r] = "dItems"
  /\ digestItems' = (digestItems \/
                     (Broken /= "no_digest_items" /\ (res[r] = "sent" \/ IsUnknown(res[r]))))
  /\ Goto(r, "hGate")
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, existing, res,
                 budgetSpent, dSent>>

\* postsDigestHighlight && !budgetSpent && (digestReason === "sent" ||
\* recentDigest). HIGHLIGHT_WINDOW_MS is taken as still open (worst case).
HGate(r) ==
  /\ pc[r] = "hGate"
  /\ IF ~budgetSpent[r] /\ (dSent[r] \/ existing[r].st = "sent")
       THEN Goto(r, "hClaim") ELSE Goto(r, "tQuery")
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing,
                 res, budgetSpent, dSent>>

HClaim(r) ==
  /\ pc[r] = "hClaim"
  /\ IF CanClaim("top")
       THEN Claim("top") /\ Goto(r, "hSend")
       ELSE UNCHANGED row /\ Goto(r, "tQuery")
  /\ UNCHANGED <<posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing, res,
                 budgetSpent, dSent>>

\* pickDigestHighlight + sendStory. The pick reads the day card only: it
\* never looks at earlier trending posts. No postable story: recordSkipped.
HSend(r) ==
  /\ pc[r] = "hSend"
  /\ \/ /\ row' = [row EXCEPT !["top"] = [st |-> "skipped", att |-> @.att + 1]]
        /\ Goto(r, "tQuery")
        /\ UNCHANGED <<posted, storyPosts, trendThenHl, res, budgetSpent>>
     \/ /\ \E o \in StoryOutcomes :
             /\ res' = [res EXCEPT ![r] = o]
             /\ posted' = [posted EXCEPT !["top"] = @ + (IF Posts(o) THEN 1 ELSE 0)]
             /\ storyPosts' = storyPosts + (IF Posts(o) THEN 1 ELSE 0)
             /\ trendThenHl' = (trendThenHl \/ (Posts(o) /\ posted["X"] > 0))
             /\ budgetSpent' = [budgetSpent EXCEPT ![r] = @ \/ (o = "deferred")]
        /\ Goto(r, "hRecord")
        /\ UNCHANGED row
  /\ UNCHANGED <<hlThenTrend, digestItems, existing, dSent>>

HRecord(r) ==
  /\ pc[r] = "hRecord"
  /\ Record("top", res[r])
  /\ Goto(r, "tQuery")
  /\ UNCHANGED <<posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing, res,
                 budgetSpent, dSent>>

\* Trending: classifyTrendingSkip (hours, cap, gap, rank bar are free
\* choices here) and buildTrendingQuery, one SELECT that drops X when its own
\* row is sent, ambiguous, sending, or out of attempts.
TQuery(r) ==
  /\ pc[r] = "tQuery"
  /\ IF ~budgetSpent[r]
          /\ ~(row["X"].st \in PostedStatuses \/ row["X"].att >= MaxAttempts)
       THEN \/ Goto(r, "tPosted")
            \/ Goto(r, "done")     \* outside hours, cap, gap, rank bar
       ELSE Goto(r, "done")
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing,
                 res, budgetSpent, dSent>>

\* loadPostedEvents + dedupReason: X is a story of a digest that is sent,
\* ambiguous or sending, through notify_digest_items. The highlight row
\* (digest:<date>:top) is outside both queries.
TPosted(r) ==
  /\ pc[r] = "tPosted"
  /\ IF digestItems /\ row["digest"].st \in PostedStatuses
       THEN Goto(r, "done") ELSE Goto(r, "tClaim")
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing,
                 res, budgetSpent, dSent>>

TClaim(r) ==
  /\ pc[r] = "tClaim"
  /\ IF CanClaim("X")
       THEN Claim("X") /\ Goto(r, "tSend")
       ELSE UNCHANGED row /\ Goto(r, "done")
  /\ UNCHANGED <<posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing, res,
                 budgetSpent, dSent>>

TSend(r) ==
  /\ pc[r] = "tSend"
  /\ \E o \in StoryOutcomes :
       /\ res' = [res EXCEPT ![r] = o]
       /\ posted' = [posted EXCEPT !["X"] = @ + (IF Posts(o) THEN 1 ELSE 0)]
       /\ storyPosts' = storyPosts + (IF Posts(o) THEN 1 ELSE 0)
       /\ hlThenTrend' = (hlThenTrend \/ (Posts(o) /\ posted["top"] > 0))
  /\ Goto(r, "tRecord")
  /\ UNCHANGED <<row, trendThenHl, digestItems, existing, budgetSpent, dSent>>

TRecord(r) ==
  /\ pc[r] = "tRecord"
  /\ Record("X", res[r])
  /\ Goto(r, "done")
  /\ UNCHANGED <<posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing, res,
                 budgetSpent, dSent>>

\* The isolate dies, the step times out, or a D1 write throws: the run stops
\* here and nothing after this point happens. A retry is another Run.
Crash(r) ==
  /\ Crashes
  /\ pc[r] \notin {"idle", "done"}
  /\ Goto(r, "done")
  /\ UNCHANGED <<row, posted, storyPosts, hlThenTrend, trendThenHl, digestItems, existing,
                 res, budgetSpent, dSent>>

Next ==
  \E r \in Runs :
    \/ Start(r) \/ DRead(r) \/ DClaim(r) \/ DSend(r) \/ DRecord(r) \/ DItems(r)
    \/ HGate(r) \/ HClaim(r) \/ HSend(r) \/ HRecord(r)
    \/ TQuery(r) \/ TPosted(r) \/ TClaim(r) \/ TSend(r) \/ TRecord(r)
    \/ Crash(r)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* The digest goes to the channel at most once per date.
DigestOnce == posted["digest"] <= 1
\* The highlight goes out at most once per date.
HighlightOnce == posted["top"] <= 1
\* A trending story goes out at most once.
TrendingOnce == posted["X"] <= 1
\* A highlight is in the channel only if the digest surely is.
HighlightAfterDigest == posted["top"] > 0 => posted["digest"] > 0
\* Once the highlight posted story X, trending never posts X again.
NoTrendingAfterHighlight == ~hlThenTrend
\* Once trending posted story X, the highlight never posts X again.
NoHighlightAfterTrending == ~trendThenHl
\* Story X is posted on its own (highlight or trending) at most once.
StoryOnce == storyPosts <= 1
=============================================================================
