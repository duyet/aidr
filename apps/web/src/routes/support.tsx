import {
  createFileRoute,
  Link,
  stripSearchParams,
} from "@tanstack/react-router";
import { ContentPage, PageSection } from "../components/ContentPage";
import { headRouteInput } from "../lib/head-route";
import type { RootSearch } from "../lib/locale-routing";
import { pageHead } from "../lib/seo";

export const Route = createFileRoute("/support")({
  search: {
    middlewares: [stripSearchParams<RootSearch>(["lang", "locale"])],
  },
  head: ({ match }) =>
    pageHead({
      path: "/support",
      title: "Support | aidr.today",
      description:
        "Help for the AI;DR website, iPhone app and Chrome extension, and how to reach us.",
      route: headRouteInput(match),
    }),
  component: SupportPage,
});

const SECTIONS: [string, string][] = [
  [
    "iPhone app: what it is",
    "AI;DR for iPhone shows the day's ranked AI news in English and Vietnamese, with offline reading and optional notifications. It needs iOS 18 or later and is for iPhone only. Reading needs no account. To try upcoming builds, see the iPhone app page on aidr.today/ios.",
  ],
  [
    "A summary or translation is wrong",
    "Every summary and translation is written by AI and can be wrong. Open the story and use Read source to check the original. Email us the story link and what is wrong, and we fix or remove it.",
  ],
  [
    "Remove a source or a picture",
    "Publishers can ask us to stop showing their headlines or pictures. Email the domain or the story link and we remove it.",
  ],
  [
    "iPhone app: the daily edition does not arrive",
    "Open the app, tap Aa, turn on Allow notifications, then Daily edition, and pick a Time. If notifications are off in iPhone Settings > Notifications > AI;DR, turn them on there. The app finds a new edition when you open it or when iPhone refreshes it in the background, so a notification can arrive late. Open the app now and then.",
  ],
  [
    "iPhone app: stories look old or say Offline",
    "The app shows the edition it saved last when there is no network, with the time it was saved. Pull down on Today to refresh once you are online again.",
  ],
  [
    "Your data",
    "The iPhone app and the Chrome extension keep your settings on your device only. Deleting the app or the extension deletes them. Reading needs no account. Suggest a story uses an optional aidr.today website account. To delete it, open Aa, Settings, Delete aidr.today account in the app, or go to aidr.today/account. See the privacy page for what the website and the API record.",
  ],
];

function SupportPage() {
  return (
    <ContentPage
      title="Support"
      lede={
        <>
          Help for the AI;DR website, iPhone app and Chrome extension. Email{" "}
          <a href="mailto:me@duyet.net">me@duyet.net</a>. We answer within a few
          days.
        </>
      }
    >
      {SECTIONS.map(([title, body]) => (
        <PageSection key={title} title={title}>
          <p>{body}</p>
        </PageSection>
      ))}
      <p>
        <Link to="/privacy">Privacy</Link>
        {" · "}
        <Link to="/terms">Terms</Link>
        {" · "}
        <Link to="/about">About</Link>
      </p>
    </ContentPage>
  );
}
