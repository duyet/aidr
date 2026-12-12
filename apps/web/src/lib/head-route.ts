import type { RouteIndexabilityInput } from "./route-indexability";
import { getRouteSearch, unavailableRouteSearch } from "./route-search";

export function headRouteInput(match: {
  pathname?: string;
  status?: string;
}): RouteIndexabilityInput {
  let search: URLSearchParams;
  try {
    search = getRouteSearch();
  } catch {
    search = unavailableRouteSearch();
  }
  return {
    pathname: match.pathname ?? "/",
    search,
    status:
      match.status === "notFound"
        ? 404
        : match.status === "error"
          ? 500
          : undefined,
  };
}
