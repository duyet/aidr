import { createFileRoute } from "@tanstack/react-router";
import { ContributeShell } from "../components/contribute/ContributeShell";
import { headRouteInput } from "../lib/head-route";
import { localizedPageHead } from "../lib/seo";
import { validateSubmitSearch } from "../lib/submit-prefill";

function ContributeNew() {
  const { url } = Route.useSearch();
  return <ContributeShell mode="new" initialUrl={url} />;
}

export const Route = createFileRoute("/contribute/new")({
  head: ({ match }) =>
    localizedPageHead({
      path: "/contribute/new",
      title:
        match.context.lang === "vi"
          ? "Gửi bài viết | AI;DR"
          : "Submit a story | AI;DR",
      lang: match.context.lang,
      route: headRouteInput(match),
    }),
  validateSearch: validateSubmitSearch,
  component: ContributeNew,
});
