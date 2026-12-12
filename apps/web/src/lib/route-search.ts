import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";
import { subscribeLinkToRender } from "./analytics/url-privacy";

const QUERY_UNAVAILABLE = "__route_query_unavailable";

export function unavailableRouteSearch(): URLSearchParams {
  return new URLSearchParams([[QUERY_UNAVAILABLE, ""]]);
}

export const getRouteSearch = createIsomorphicFn()
  .client(() => {
    const search = new URLSearchParams(window.location.search);
    const link = subscribeLinkToRender(window.history.state, false);
    if (link) search.set(link.kind, link.token);
    return search;
  })
  .server(() => {
    try {
      return new URL(getRequestUrl()).searchParams;
    } catch {
      return unavailableRouteSearch();
    }
  });
