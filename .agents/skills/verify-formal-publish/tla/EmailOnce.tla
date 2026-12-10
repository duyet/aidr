----------------------------- MODULE EmailOnce -----------------------------
(***************************************************************************)
(* One confirmed subscriber, one local date, the daily mail lane:          *)
(*   sendEmailLane / claimStamp / releaseStamp                             *)
(*   (apps/web/worker/subscribe/send.ts), sendSubscriberEmail              *)
(*   (apps/web/worker/mail/send.ts).                                       *)
(* Each Run is one sendDailyTldr call (an ingest run's "email-digest"      *)
(* step, its retry, or an overlapping forced run). The subscriber row is   *)
(* read once when the lane loads subscribers; the stamp is a compare and   *)
(* swap on subscribers.last_sent_date.                                     *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Runs,
          AmbiguousThrow,  \* EMAIL.send can throw after the mail was accepted
          Broken           \* "none" or "no_claim_stamp"

VARIABLES stamp,      \* subscribers.last_sent_date: "old" or "today"
          delivered,  \* digests that reached the inbox for today
          pc, from    \* per run: program counter, last_sent_date it read

vars == <<stamp, delivered, pc, from>>

Init ==
  /\ stamp = "old"
  /\ delivered = 0
  /\ pc = [r \in Runs |-> "idle"]
  /\ from = [r \in Runs |-> "old"]

Goto(r, l) == pc' = [pc EXCEPT ![r] = l]

\* The lane's SELECT of subscribers, then shouldSendForSubscriber.
Load(r) ==
  /\ pc[r] = "idle"
  /\ from' = [from EXCEPT ![r] = stamp]
  /\ IF stamp = "today" THEN Goto(r, "done") ELSE Goto(r, "claim")
  /\ UNCHANGED <<stamp, delivered>>

\* claimStamp: UPDATE subscribers SET last_sent_date = to
\*   WHERE email = ? AND last_sent_date IS from
Claim(r) ==
  /\ pc[r] = "claim"
  /\ IF Broken = "no_claim_stamp"
       THEN Goto(r, "send") /\ UNCHANGED stamp
       ELSE IF stamp = from[r]
              THEN stamp' = "today" /\ Goto(r, "send")
              ELSE Goto(r, "done") /\ UNCHANGED stamp
  /\ UNCHANGED <<delivered, from>>

\* sendSubscriberEmail returns true, or false from its catch. A false
\* answer releases the stamp whether or not the mail went out.
Send(r) ==
  /\ pc[r] = "send"
  /\ \/ /\ delivered' = delivered + 1
        /\ IF Broken = "no_claim_stamp" THEN Goto(r, "stampAfter") ELSE Goto(r, "done")
     \/ /\ Goto(r, "release")                  \* threw, nothing sent
        /\ UNCHANGED delivered
     \/ /\ AmbiguousThrow                      \* threw after the mail was accepted
        /\ delivered' = delivered + 1
        /\ Goto(r, "release")
  /\ UNCHANGED <<stamp, from>>

\* Only for the seeded bug: stamp after the send instead of claiming before.
StampAfter(r) ==
  /\ pc[r] = "stampAfter"
  /\ stamp' = "today"
  /\ Goto(r, "done")
  /\ UNCHANGED <<delivered, from>>

\* releaseStamp: swap today back to the value the run read.
Release(r) ==
  /\ pc[r] = "release"
  /\ stamp' = IF Broken = "no_claim_stamp" THEN stamp
              ELSE IF stamp = "today" THEN from[r] ELSE stamp
  /\ Goto(r, "done")
  /\ UNCHANGED <<delivered, from>>

Crash(r) ==
  /\ pc[r] \notin {"idle", "done"}
  /\ Goto(r, "done")
  /\ UNCHANGED <<stamp, delivered, from>>

Next == \E r \in Runs :
          Load(r) \/ Claim(r) \/ Send(r) \/ StampAfter(r) \/ Release(r) \/ Crash(r)

Spec == Init /\ [][Next]_vars

\* A subscriber gets at most one daily digest per local date.
EmailOnce == delivered <= 1
=============================================================================
