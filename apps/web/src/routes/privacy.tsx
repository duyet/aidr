import { createFileRoute, Link } from "@tanstack/react-router";
import { ContentPage, PageSection } from "../components/ContentPage";
import { PrivacyVi } from "../components/PrivacyVi";
import { headRouteInput } from "../lib/head-route";
import { useLang } from "../lib/lang-context";
import { localizedPageHead } from "../lib/seo";
import { SITE_URL } from "../lib/site";

export const Route = createFileRoute("/privacy")({
  head: ({ match }) => {
    const lang = match.context.lang;
    return localizedPageHead({
      path: "/privacy",
      title:
        lang === "vi" ? "Quyền riêng tư | aidr.today" : "Privacy | aidr.today",
      description:
        lang === "vi"
          ? "Chính sách quyền riêng tư của aidr.today, tiện ích Chrome aidr và ứng dụng AI;DR cho iPhone."
          : "Privacy policy for aidr.today, the aidr Chrome new-tab extension and the AI;DR iPhone app.",
      lang,
      route: headRouteInput(match),
    });
  },
  component: PrivacyPage,
});

function PrivacyPage() {
  if (useLang() === "vi") return <PrivacyVi />;
  return (
    <ContentPage
      title="Privacy"
      lede={
        <>
          Effective 23 December 2026. This policy covers{" "}
          <a href={SITE_URL}>{SITE_URL}</a>, the aidr Chrome new-tab extension
          and the AI;DR iPhone app. Contact{" "}
          <a href="mailto:me@duyet.net">me@duyet.net</a>.
        </>
      }
    >
      <PageSection title="Single purpose">
        <p>
          The extension replaces Chrome's new tab with the public AI;DR digest
          and top stories from aidr.today. It does nothing else.
        </p>
      </PageSection>

      <PageSection title="What we collect">
        <ul>
          <li>
            <strong className="text-foreground">Website content.</strong> The
            extension fetches public JSON from{" "}
            <code>https://aidr.today/api/public</code> and, when available,{" "}
            <code>/api/feed</code>. It holds story titles, URLs, summaries,
            tags, and thumbnail URLs already on the site. It is not your
            browsing history.
          </li>
          <li>
            <strong className="text-foreground">Reader settings.</strong> The
            website keeps your display settings, the topics you pick and your
            "Only my topics" choice in <code>localStorage</code> in this
            browser, and the order it last showed you each day's stories, to
            mark which ones moved up or down. Your language is also kept in a
            first-party cookie, <code>news_lang</code>, for a year, so the
            server can send the page in that language. We keep no copy of the
            settings, topics or order. The same goes for what the site learns
            from the stories you open, hide or ask to see less of: it stays in
            this browser and is never sent.
          </li>
          <li>
            <strong className="text-foreground">Reports and feedback.</strong>{" "}
            When you report a problem with a story (a summary, a translation, a
            picture, a video, a link or an Explain answer), we store which story
            and one reason from a fixed list, with your IP address as a one-way
            hash, never the address itself. The hash counts one reader once and
            limits each reader to 30 reports a day. You can also send free-text
            feedback: up to 500 characters, at most 3 a day. We delete the text
            after 90 days and the rest of a report after a year. The text goes
            to no model and is never copied into a public issue, so leave
            personal details out of it.
          </li>
          <li>
            <strong className="text-foreground">Site traffic totals.</strong>{" "}
            Once a day we read back page views, daily and monthly active users,
            top pages, and traffic sources from Google Analytics 4 for the
            Pipeline page. We store only those totals, never IP addresses or
            visitor IDs. The site also counts, per story and per day, how often
            a story is opened or its source link clicked. Each count is stored
            with the channel the visit arrived from (for example Telegram,
            email, or Facebook, read from the link's <code>ref</code> or{" "}
            <code>utm_*</code> tag) and no visitor identifier, cookie, or IP
            address. To count a story once per tab and day, your browser keeps a
            key per story in <code>sessionStorage</code>, which it clears when
            the tab closes. AI;DR never stores your IP address. To stop one
            client inflating a count, Cloudflare's rate limiter keeps a
            one-minute counter for your IP address, the story, and the action at
            the nearest Cloudflare location. Opening a story on the website, in
            the Chrome extension or in the iPhone app adds one to a public count
            for that story. Nothing about the reader is stored with it. The app
            adds one only while Settings, Privacy, Share anonymous usage is on.
            Only an open by a person is in that count: a tap that opens the
            story, or a story page where somebody then taps, types, or scrolls.
            A load with no action is kept aside and is not shown. A bot is not
            counted. Each page also adds one to a daily total for its type (the
            home page, a story, a day, and so on, never the full address) in
            exactly one class: a person, a bot, or not sure. If you then tap,
            type, or scroll, that same view moves from not sure to a person and
            is not counted twice. A bot user agent, an automated browser, or a
            bot Cloudflare has verified is the bot class. These totals store
            nothing about the reader, and a second one-minute counter for your
            IP address limits them. A bot that runs no script is not in them.
            The same opens also change the order of stories within a day on the
            homepage. Opens only multiply a story's score by at most 1.03, which
            can move it a few places and so in or out of the first 30 shown.
            They never add or remove a story from a day, a feed, the daily
            edition, or a post. The site also compares two versions of a small
            design detail. Your browser picks one at random and keeps the choice
            in <code>localStorage</code>. After you tap, type, or scroll, it
            adds one to a daily count for that version, and one more if you then
            open a story, pick a topic, or sign up. The count holds no visitor
            ID, cookie, or IP address, and the same one-minute limiter applies.
            The extension loads no analytics. When you open its new tab, switch
            language, change a section, or click a follow link on it, it sends
            one anonymous request to aidr.today, and we add one to a per-day
            count for that event (and the channel or language, for a click or a
            switch). The count holds no install ID, cookie, or IP address, and
            Cloudflare's rate limiter keeps a one-minute counter for your IP
            address, as above.
          </li>
          <li>
            <strong className="text-foreground">
              Analytics services on the website.
            </strong>{" "}
            There is no consent banner and these load for every visitor a few
            seconds after the page appears. Each one receives your IP address
            and browser details with its requests, as any server does.
            <ul>
              <li>
                Google Analytics 4 sets the <code>_ga</code> cookies and counts
                page views, how long a page stays open, and the events listed
                below. When the tag gateway is on for the domain, it loads
                through the Cloudflare Google tag gateway.
              </li>
              <li>
                PostHog sets a cookie and a <code>localStorage</code> entry with
                a random visitor ID, and records page views and the same events.
                It also autocaptures clicks and form changes on interactive
                elements, captures uncaught errors and unhandled rejections, and
                can record session replays of how you use a page when that is
                switched on in the PostHog project settings. Link addresses and
                request URLs are cleaned of search text and tokens before they
                are sent, and the replay masks request URLs the same way.
              </li>
              <li>
                Jitsu, a collector we run at j.duyet.net, receives one page
                event per page load with the page path, the referrer, and your
                browser details.
              </li>
              <li>
                Seline, a page-view counter, runs only when we switch it on.
              </li>
            </ul>
            The events are the pages you open, clicks on navigation and follow
            links, the story you open or whose source link you click, a topic
            you pick, the length (not the text) of a search, a setting you
            change, signup progress, and page load timings (Core Web Vitals,
            measured in the browser and sent to Google Analytics 4 and PostHog).
            Search text and subscribe tokens are removed from the page addresses
            the site hands these services. Google Analytics can still record a
            search term itself while its site search setting is on. The services
            keep that data under their own policies. To avoid them, block their
            cookies and scripts in your browser, or use a content blocker. The
            site works without them.
          </li>
          <li>
            <strong className="text-foreground">
              Votes, suggestions and stories you send.
            </strong>{" "}
            Voting on a story, suggesting a translation fix and sending a story
            on the website need an account. We store the story, your vote or the
            text or link you wrote, and your account id. For a suggestion or a
            story we also store the name on your account, and your IP address as
            a one-way hash, never the address itself. A vote counts toward that
            story's ranking. A suggestion or a story is checked automatically
            before it can change anything.
          </li>
          <li>
            <strong className="text-foreground">Search.</strong> When search by
            meaning is on, the words you search for are sent to Cloudflare
            Workers AI, which turns them into numbers we compare with our
            stories. We store no search words: a repeated search is recognised
            by a one-way hash, deleted after a few hours. Cloudflare's rate
            limiter keeps a one-minute counter for a hash of your IP address.
          </li>
          <li>
            <strong className="text-foreground">Sign-in.</strong> The sign-in
            pages, and any page once you hold a session, load Clerk, which sets
            its own session cookies to keep you signed in.
          </li>
          <li>
            <strong className="text-foreground">
              Aggregate request counts.
            </strong>{" "}
            For each request to the RSS feeds, the public API, the MCP server,{" "}
            <code>llms.txt</code>, and the Markdown pages, we add one data point
            to a Cloudflare Analytics Engine dataset. It holds the kind of
            request, the route with ids and dates removed, the MCP tool name,
            the response status, and one coarse client type (MCP client, feed
            reader, browser, bot, or other). It holds no IP address, user agent,
            query string, or identifier, and it is used only to see how much
            each surface is read.
          </li>
          <li>
            <strong className="text-foreground">
              Local settings and cache.
            </strong>{" "}
            Theme, language, and a copy of the last digest live in{" "}
            <code>chrome.storage</code> on your device, so a new tab still shows
            news when you are offline.
          </li>
          <li>
            <strong className="text-foreground">Email contributions.</strong> If
            you sign in and mail submit@aidr.today, we keep the text you wrote
            (not quoted mail or attachments), its links, and the sending address
            until we acknowledge it. Then we drop the address. Text kept as a
            comment is cleared after 90 days. Mail from an address with no
            account keeps no content, only a reason and a hash.
          </li>
          <li>
            <strong className="text-foreground">Email digest.</strong> If you
            subscribe, we keep your address, language, delivery settings, the
            page you signed up from, a log of which mails we sent you, and your
            "was this useful" votes under your unsubscribe token. Unsubscribing
            deletes all of it at once. Nothing about you stays behind.
          </li>
        </ul>
        <p>
          No ads and no sale of data. Accounts exist only on the website. We use
          the data only to run and rank the digest, report traffic totals and
          handle what you send us.
        </p>
      </PageSection>

      <PageSection title="Permissions">
        <ul>
          <li>
            <code>storage</code> holds settings and the local digest cache.
          </li>
          <li>
            <code>https://aidr.today/*</code> fetches the public digest. No
            other hosts.
          </li>
          <li>
            Optional <code>localhost</code> and <code>127.0.0.1</code> are only
            for pointing the extension at a local Worker. Chrome asks first.
          </li>
        </ul>
      </PageSection>

      <PageSection title="Remote code">
        <p>
          All extension code ships in the package. New-tab pages never load
          scripts from the network.
        </p>
      </PageSection>

      <PageSection title="iPhone app" id="iphone-app">
        <ul>
          <li>
            Reading needs no account. Signing in is optional; if you do, Clerk,
            our sign-in provider, receives your email address, name and account
            id. The app loads no third-party analytics, advertising or tracking
            code, and it does not ask to track you. Contribute opens
            aidr.today/contribute in an in-app Safari view, where sending a
            story needs an aidr.today website account. Pages of aidr.today
            opened in that view, such as a story page, Contribute, Privacy or
            Support, are website pages, so the website's analytics services
            above apply there. You can delete your account at any time at{" "}
            <a href={`${SITE_URL}/account`}>{SITE_URL}/account</a>, or in the
            app under Settings, Privacy, Delete account.
          </li>
          <li>
            It asks aidr.today for the public edition. Like any server,
            aidr.today receives your IP address with each request and does not
            store it. Each request carries the app's name and version (for
            example <code>ios/0.1.0+12</code>), and we count API requests by
            route, status and app version, with no identifier. Once a day the
            app also tells the server it was opened, with no identifier.
          </li>
          <li>
            The last edition and a picture cache stay on your iPhone. Your app
            settings (topics, timeline, language, look, text size and
            notification choices) stay on your iPhone too while you are signed
            out, and nothing about them is sent. Once you sign in, they are
            stored with your account on aidr.today, linked to your account id,
            so your other devices signed in to the same account get them.
            Permission to notify stays on each device and is never stored with
            your account. Signing out keeps the copy on your iPhone. Deleting
            your account deletes the stored settings. Deleting the app deletes
            what is on the iPhone. Syncing adds no analytics.
          </li>
          <li>
            <strong className="text-foreground">Ask about this story.</strong>{" "}
            When this is switched on, a signed-in reader can ask an AI model
            about the story on screen. The app first shows what is sent and asks
            you to agree; until then nothing is sent. Each question sends
            aidr.today your question, the story and your language. Our server
            passes to an AI model provider, through AnyRouter (today for models
            from DeepSeek and Google), the question, the story, the last few
            messages about that story, the notes you asked it to remember and
            the topics you ask about, without your name, email or account id.
            When the answer needs the web, a short search query the model writes
            goes to Firecrawl, a web search service, also without your name,
            email or account id. Search by meaning, if on, sends the model's
            search words to Cloudflare Workers AI. Please keep personal details
            out of your questions. We store the questions, answers and topics
            for 90 days, up to 400 messages, and the notes for a year, up to 20,
            linked to your account id and kept apart from every other reader's.
            They are used only to answer you. We also count your questions for
            the day, to keep the daily limit. You can read and delete all of it
            in the app under Settings, Privacy, Story questions, and deleting
            your account deletes it. The count for the day stays until the next
            day. AI answers can be wrong, so check the linked sources.
          </li>
          <li>
            List thumbnails come through aidr.today. Larger pictures, and the
            picture in the daily reminder, load from the publisher, which
            receives your IP address like any web server. Read original opens
            the page in an in-app Safari view, where the publisher's own policy
            applies.
          </li>
          <li>
            Notifications (the daily edition, a new edition, trending stories
            and the weekly edition) are made on your iPhone after it checks
            aidr.today. In app versions with push alerts, trending alerts can
            also arrive as push notifications from our server, with a silent
            push that refreshes the app when a new edition is out. For that the
            app sends aidr.today a push token, a random install id (we store
            only its hash), your language, the kinds you chose (your timeline
            decides which: the news kinds, the paper of the day or model
            releases), your time zone and the app version. While "Only my
            topics" is on, it also sends the topics you follow, so trending
            alerts match them. None of this is linked to an account. It is
            deleted when you turn notifications off, and the token is no longer
            used once Apple reports it invalid. The daily reminder stays a local
            notification. Turn each kind off in the app, or all of them in iOS
            Settings. The Feed tab can play the day's AI;DR video in YouTube's
            embedded player (youtube-nocookie.com), which the app loads in a web
            view. YouTube receives your IP address and applies Google's privacy
            policy. Share as image builds the picture on your iPhone and uploads
            nothing.
          </li>
          <li>
            Your choices: turn notifications off in the app or in iOS Settings,
            and delete the app to remove its data. Without an account we keep
            nothing tied to you on our servers from the app. A push registration
            holds no name, email or account.
          </li>
          <li>
            Anonymous usage: unless you turn off Settings, Privacy, Share
            anonymous usage, the app sends counts such as an app open, a story
            opened, shared or liked, a language switch or a notification switch.
            Each has fixed values only: no story, title, link, name, email or
            location. They carry a random id the app makes on your iPhone. It is
            not your account, your advertising id or your vendor id, and it is
            deleted when you turn the switch off. The app sends them to
            aidr.today, which forwards them to PostHog without your IP address
            or location. The website uses the same PostHog project, and the
            events from the app are marked as coming from iOS. While that switch
            is on, opening a story also adds one to its public count on
            aidr.today, as a person, because a tap started it. That count stores
            nothing about the reader. While the switch is off, an open in the
            app does not add to it. The app also compares two versions of a
            small design detail. It picks one at random, keeps the choice on
            your iPhone, and while the switch is on adds one to a count on
            aidr.today when you see that detail, and one more if you then open a
            story. That count holds no ID and is not sent to PostHog. A
            Cloudflare rate limiter keeps a one-minute counter for your IP
            address, which we never store.
          </li>
        </ul>
      </PageSection>

      <PageSection title="Sharing and retention">
        <p>
          The public JSON request goes to aidr.today, a Cloudflare Worker. We
          share extension settings with no one. The local cache stays on your
          device until you clear extension data or uninstall.
        </p>
      </PageSection>

      <PageSection title="Changes">
        <p>
          If data handling changes, we update this page, the extension listing
          and the App Store listing before the new version ships.
        </p>
      </PageSection>

      <p>
        <Link to="/terms">Terms of use</Link>
        {" · "}
        <Link to="/support">Support</Link>
      </p>
    </ContentPage>
  );
}
