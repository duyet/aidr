import { createFileRoute, redirect } from "@tanstack/react-router";
import { validateSubmitSearch } from "../lib/submit-prefill";

export const Route = createFileRoute("/submit")({
  validateSearch: validateSubmitSearch,
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/contribute/new", search, statusCode: 301 });
  },
});
