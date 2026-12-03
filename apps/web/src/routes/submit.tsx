import { createFileRoute, redirect } from "@tanstack/react-router";
import { validateSubmitSearch } from "../lib/submit-prefill";

/** Old URL: the form now lives at /contribute/new (history at /contribute).
 *  Kept as a redirect so shared and llms.txt links keep working. A valid
 *  `?url=` rides along to pre-fill the form. */
export const Route = createFileRoute("/submit")({
  validateSearch: validateSubmitSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/contribute/new", search, statusCode: 301 });
  },
});
