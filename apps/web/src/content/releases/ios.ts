/**
 * What /changelog says about an iPhone release, in the words of its App Store
 * "What's New" (apps/ios/AppStore/metadata.en.md), keyed by version. A
 * version without a note here shows the lines the generator keeps from the
 * release-please changelog. English only, like the page.
 */
import type { ChangelogItem } from "../../lib/changelog/types";

export const IOS_NOTES: Record<string, ChangelogItem[]> = {
  "0.1.81": [
    {
      stage: "new",
      en: "On iPad, Feed opens on a grid of cards too: two across in portrait, three in landscape.",
    },
    {
      stage: "new",
      en: "The layout button is on Feed as well. Automatic, List or Grid applies to Today and Feed together.",
    },
  ],
  "0.1.80": [
    {
      stage: "improved",
      en: "On iPad, a story opens with its whole picture in a card, clear of the top bar.",
    },
    {
      stage: "improved",
      en: "On iPad, Feed lists every story of the brief on its first page, and Archive shows three weeks across.",
    },
    {
      stage: "fixed",
      en: "The top story no longer shows its headline twice.",
    },
  ],
  "0.1.79": [
    {
      stage: "new",
      en: "On iPad, Today is a grid of cards: two across in portrait, three in landscape.",
    },
    {
      stage: "new",
      en: "Prefer a list? Tap the layout button at the top, or open Settings.",
    },
    {
      stage: "new",
      en: "Stories show how many times people opened them, on the web, in Chrome and in the app.",
    },
    {
      stage: "improved",
      en: "The app counts one open per story per day and does not say who you are. Turn it off in Settings > Privacy.",
    },
  ],
  "0.1.73": [
    {
      stage: "fixed",
      en: "Send to AI;DR is in the share sheet twice.",
    },
    {
      stage: "improved",
      en: "It is an icon in the top row, and a row in the action list.",
    },
    {
      stage: "improved",
      en: "Turn it on in either place. Once is enough.",
    },
    {
      stage: "improved",
      en: "A link from another app is then sent to AI;DR.",
    },
    {
      stage: "improved",
      en: "If AI;DR already has the story, it tells you.",
    },
  ],
  "0.1.72": [
    {
      stage: "new",
      en: "Send a link to AI;DR from the share sheet.",
    },
    {
      stage: "new",
      en: "It shows up as Send to AI;DR.",
    },
    {
      stage: "improved",
      en: "A page, a link, or text that contains a link all work.",
    },
    {
      stage: "improved",
      en: "AI;DR reads what you send.",
    },
    {
      stage: "improved",
      en: "If it already has the story, it tells you.",
    },
  ],
  "0.1.71": [
    {
      stage: "fixed",
      en: "Titles on the iOS look use the system font.",
    },
    {
      stage: "improved",
      en: "On iPad the story picture lines up with the text.",
    },
    {
      stage: "improved",
      en: "A day, a week, papers and models use that same column.",
    },
    {
      stage: "improved",
      en: "The month grid stays the size it is on iPhone.",
    },
    {
      stage: "improved",
      en: "Settings on iPad opens as a smaller sheet.",
    },
  ],
  "0.1.70": [
    {
      stage: "new",
      en: "AI;DR now runs on iPad.",
    },
    {
      stage: "improved",
      en: "Turn the iPad or resize the window, and the layout follows.",
    },
    {
      stage: "improved",
      en: "On a wide screen the tabs sit in a sidebar.",
    },
    {
      stage: "improved",
      en: "Stories and the brief stay in a reading column.",
    },
    {
      stage: "improved",
      en: "On iPhone it stays portrait, with the tabs along the bottom.",
    },
  ],
  "0.1.62": [
    {
      stage: "improved",
      en: "The home-screen widget shows the latest post's picture behind a short title.",
    },
    {
      stage: "improved",
      en: "Paper of the day on Today is one line. Tap it to open the paper.",
    },
  ],
  "0.1.61": [
    {
      stage: "fixed",
      en: "A short paper abstract keeps a number such as 2.4 whole.",
    },
    {
      stage: "improved",
      en: "Every widget size leads with the latest post and one short line under the title.",
    },
  ],
  "0.1.60": [
    {
      stage: "new",
      en: "Long-press the home-screen widget and pick News, Paper of the day, or Models.",
    },
  ],
  "0.1.59": [
    {
      stage: "improved",
      en: "A long paper abstract starts short, and you can open the rest.",
    },
  ],
  "0.1.58": [
    {
      stage: "improved",
      en: "A paper is one picture, a title, and a short abstract.",
    },
  ],
  "0.1.57": [
    {
      stage: "fixed",
      en: "The first page of a paper stays up while the rest of the PDF loads.",
    },
  ],
  "0.1.56": [
    {
      stage: "new",
      en: "Each lab has its own banner on the model page.",
    },
  ],
  "0.1.55": [
    {
      stage: "new",
      en: "A model keeps its description, its reasoning level, and the pictures from the release post.",
    },
  ],
  "0.1.54": [
    {
      stage: "fixed",
      en: "Press and hold the top story and the menu stays open.",
    },
  ],
  "0.1.53": [
    {
      stage: "new",
      en: "A link in a story opens inside the app.",
    },
    {
      stage: "improved",
      en: "Pull up on a story and the next one slides in from the bottom.",
    },
  ],
  "0.1.52": [
    {
      stage: "improved",
      en: "Open a paper's PDF from the paper card.",
    },
  ],
  "0.1.51": [
    {
      stage: "new",
      en: "The first page of a paper shows up before the rest of the PDF has downloaded.",
    },
  ],
  "0.1.50": [
    {
      stage: "new",
      en: "Share a page to AI;DR from another app, and the suggestion keeps the page title.",
    },
    {
      stage: "new",
      en: "A model page shows the lab announcement, one post from X, and its picture.",
    },
    {
      stage: "new",
      en: "While a paper is still loading, you can read the abstract and open the PDF.",
    },
    {
      stage: "fixed",
      en: "The Pareto chart has one point per model, and the axis label sits clear of the footnote.",
    },
  ],
  "0.1.49": [
    {
      stage: "new",
      en: "Share a link to AI;DR from another app.",
    },
    {
      stage: "improved",
      en: "Setup in Vietnamese is shorter, the Remind button is easy to read, and an X photo is credited to the post.",
    },
    {
      stage: "improved",
      en: "Settings can open the interest setup again, and a story slides up to the next one.",
    },
  ],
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
