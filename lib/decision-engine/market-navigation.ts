import type { RefinementEvent } from "../comps-refinement-history";

/** Recommended geographic and configuration searches are optional for a
 * deliberate Verdict request. Actual work in progress still blocks it. */
export function canRequestVerdict(searchInProgress: boolean, verdictTransitioning: boolean) {
  return !searchInProgress && !verdictTransitioning;
}

/** A completed, successful automatic refinement may advance again. A manual
 * search, restored/unknown handoff, unfinished tracking, or an unfulfilled
 * cross-check must never cause invisible automatic advancement. */
export function canAutoAdvanceAfterSearch(input: {
  handedOff: boolean;
  automaticPassFinished: boolean;
  refinementTracking: boolean;
  needsCrossCheck: boolean;
  lastSearch?: Pick<RefinementEvent, "status"> & { origin?: "automatic" | "manual" };
}) {
  if (input.refinementTracking || input.needsCrossCheck || input.lastSearch?.status === "failed") return false;
  if (!input.handedOff) return true;
  return input.automaticPassFinished && input.lastSearch?.origin === "automatic" &&
    (input.lastSearch.status === "improved" || input.lastSearch.status === "partial" || input.lastSearch.status === "unchanged");
}
