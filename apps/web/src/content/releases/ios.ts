/**
 * What /changelog says about an iPhone release, in the words of its App Store
 * "What's New" (apps/ios/AppStore/metadata.en.md), keyed by version. A
 * version without a note here shows the lines the generator keeps from the
 * release-please changelog. English only, like the page.
 */
import type { ChangelogItem } from "../../lib/changelog/types";

export const IOS_NOTES: Record<string, ChangelogItem[]> = {
  "0.1.48": [
    {
      stage: "improved",
      en: "On a story, Length sits under More, and the lists keep the length you pick.",
    },
    {
      stage: "improved",
      en: "Share a story and the text starts with the title and ends with the link.",
    },
    {
      stage: "improved",
      en: "A model that only changes its reasoning setting, such as High or Low, is listed once.",
    },
    {
      stage: "new",
      en: "Each model can show a kind, such as LLM, Audio or Decision, and the Models filter can keep one kind.",
    },
    {
      stage: "improved",
      en: "Benchmark names sit above the bars, and a lab in the filter shows its logo.",
    },
    {
      stage: "new",
      en: "A story about a model links to that model's page.",
    },
    {
      stage: "improved",
      en: "Paper of the day keeps that English name when the app is in Vietnamese.",
    },
    {
      stage: "improved",
      en: "Settings has Run setup again, including after Skip.",
    },
    {
      stage: "improved",
      en: "The Vietnamese setup screens say what each step does, in shorter lines.",
    },
  ],
  "0.1.47": [
    {
      stage: "new",
      en: "Tap a link to aidr.today in Messages or Mail and the app opens that story, day, papers page or model list.",
    },
    {
      stage: "fixed",
      en: "A picture is credited to the site that posted it, not the address of the image file.",
    },
    {
      stage: "improved",
      en: "Paper of the day calls the diagram a diagram, and the note under it is four short sentences.",
    },
    {
      stage: "new",
      en: "On a story, More has Length: Very short, Short or Medium. Settings, then Layout, has the same choice, and the lists follow it.",
    },
    {
      stage: "new",
      en: "Notifications can wait for Morning, Day, Evening or hours you set, and for weekdays only. A banner outside those hours waits.",
    },
  ],
  "0.1.38": [
    {
      stage: "improved",
      en: "The Models timeline is in English in both languages: headings, dates, filter, Show more and its name in the AI;DR menu.",
    },
  ],
  "0.1.37": [
    {
      stage: "fixed",
      en: "The Flagship badge is easy to read in dark mode.",
    },
    {
      stage: "improved",
      en: "A model's page hides the details its lab has not published, and the Benchmark section only shows when there are results.",
    },
    {
      stage: "new",
      en: "Models on AnyRouter get an AnyRouter button that opens their page.",
    },
    {
      stage: "improved",
      en: "Long-press a story for a quick preview card that opens faster.",
    },
    {
      stage: "fixed",
      en: "Just after midnight on Monday, last week's recap and the days you already opened stay on screen instead of going blank.",
    },
  ],
  "0.1.36": [
    {
      stage: "new",
      en: "Read a paper's PDF right in the app, with Open in browser and Share. The abstract page is one tap away.",
    },
    {
      stage: "new",
      en: "Model releases go back to 2020. Show more loads older months, and a filter keeps only the labs' own or flagship models.",
    },
    {
      stage: "improved",
      en: "Model releases show each lab's real logo, and model terms such as Open Weight stay in English.",
    },
    {
      stage: "fixed",
      en: "At the largest text sizes the topic button stays on Today's top bar instead of hiding under More.",
    },
  ],
  "0.1.35": [
    {
      stage: "fixed",
      en: "Just after midnight, Today keeps its trending tags and topics instead of emptying out.",
    },
    {
      stage: "new",
      en: "Model releases as a compact timeline with each lab's logo, a page per release with related news and benchmarks, and Compare.",
    },
    {
      stage: "new",
      en: "Papers show related news, related models and more papers like them, with the last three months filled in.",
    },
    {
      stage: "new",
      en: "Share on a Feed page sends a picture of the page with its link.",
    },
    {
      stage: "improved",
      en: "Every topic in the View sheet has its own icon, and quiet topics fold under More topics.",
    },
  ],
  "0.1.34": [
    {
      stage: "new",
      en: "New app icon and launch screen, drawn from the semicolon in the AI;DR wordmark.",
    },
    {
      stage: "new",
      en: "A taste test in Settings > Interests. Like or hide a few of today's stories to set what the Feed shows first.",
    },
    {
      stage: "new",
      en: "The Feed keeps learning from your likes, hides and opens, and all of it stays on your iPhone.",
    },
    {
      stage: "new",
      en: "Tap the AI;DR logo on Today to switch between News, Paper of the day and Model releases.",
    },
    {
      stage: "new",
      en: "Pick several topics at once, or turn on Only my topics.",
    },
    {
      stage: "new",
      en: "A clearer View sheet on Today that shows where every choice stands.",
    },
    { stage: "new", en: "Five new topics." },
    {
      stage: "new",
      en: "Paper stories show the paper's figure above its diagram.",
    },
    { stage: "improved", en: "Swiping through the Feed is smoother." },
    {
      stage: "improved",
      en: "The swipe hint pulses three times, then rests.",
    },
  ],
};
