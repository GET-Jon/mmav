import { derivativeQueries } from "../marketcheck/model-derivative";
import { hasPropulsionRetrievalTranslation } from "../autodev/discovery-models";

export type CompSearchAction =
  | "complete"
  | "broaden-vehicle"
  | "expand-geography"
  | "national-discovery"
  | "discovered-markets"
  | "manual-review";

export type CompSearchOrchestrationInput = {
  includedCount: number;
  primaryCompCount?: number;
  confidence: string;
  returnedListings: number;
  usableListings: number;
  modelMismatchCount: number;
  qualityBelowThresholdCount: number;
  generationMismatchCount: number;
  regionsSearched: number;
  unsearchedExpansionMarkets: number;
  hasTaxonomyFallback: boolean;
  trimRelaxed: boolean;
  nationalDiscoveryAttempted: boolean;
  nationalDiscoveryTotal: number;
  nationalRecommendedMarkets: number;
};

export type CompSearchRecommendation = {
  action: CompSearchAction;
  title: string;
  reason: string;
};

export type CompSearchReportEntry = {
  id: string;
  source: "MarketCheck" | "Auto.dev";
  strategy: string;
  summary: string;
  details: string[];
  apiCalls: number;
  candidateListings: number;
  usableComps: number;
  regions: string[];
  createdAt: string;
};

// Configuration discovery is independent of geographic expansion. Store the
// completed scope, not a transient pending flag, so restored evaluations and
// changes to the subject cannot inherit completion for a different vehicle.
export function configurationSearchScope(input: {
  year: string | number; make: string; model: string; vin?: string;
  mileage: number; trim?: string; drivetrain?: string; cab?: string;
  bed?: string; cylinders?: string; fuelType?: string;
}): string | null {
  const normalize = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!input.year || !input.make || !input.model || !(input.mileage > 0) ||
      !normalize(input.trim) || /^(base|unknown|unspecified)$/.test(normalize(input.trim))) return null;
  return JSON.stringify([input.year, input.make, input.model, input.vin, input.mileage,
    input.trim, input.drivetrain, input.cab, input.bed, input.cylinders,
    ...(derivativeQueries(input).length?["derivative-retrieval-v1"]:[]),
    ...(hasPropulsionRetrievalTranslation({...input,trim:input.trim||""})?["propulsion-retrieval-v2"]:[])].map(normalize));
}

export function needsConfigurationSearch(scope: string | null, completedScope: string | null): boolean {
  return scope !== null && scope !== completedScope;
}

/** This scope tracks the targeted national Auto.dev attempt, not initial regional
 * MarketCheck coverage. Never describe pending national discovery as an
 * entirely unsearched vehicle configuration. */
export function configurationSearchPresentation(
  scope: string | null,
  completedScope: string | null,
  outcome: "completed" | "unsupported" | null,
): { pending: boolean; message: string | null } {
  const pending = needsConfigurationSearch(scope, completedScope);
  if (!scope) return { pending, message: null };
  if (pending) return {
    pending,
    message: "An additional targeted national search is available for your confirmed configuration. Existing market evidence is retained.",
  };
  return {
    pending,
    message: outcome === "unsupported"
      ? "The national provider did not support the targeted filters; broader results were checked instead."
      : "Targeted national configuration search completed.",
  };
}

function normalizedConfidence(value: string) {
  return String(value || "").trim().toLowerCase();
}

export function recommendCompSearchAction(
  input: CompSearchOrchestrationInput,
  displayedEvidence?: { count: number; closeCount: number; confidence: string } | null,
): CompSearchRecommendation {
  // A preview must route based on the same evidence shown to the dealer.
  if (displayedEvidence) input = { ...input, includedCount: displayedEvidence.count, primaryCompCount: displayedEvidence.closeCount, confidence: displayedEvidence.confidence };
  const confidence = normalizedConfidence(input.confidence);
  const evidenceIsUsable =
    (input.primaryCompCount ?? input.includedCount) >= 4 && confidence !== "low" && confidence !== "weak";
  const regionalSearchIsMature = input.regionsSearched >= 5;

  if (evidenceIsUsable) {
    return {
      action: "complete",
      title: "Market evidence is usable",
      reason:
        "Lot Logic has enough qualifying evidence to continue without searching farther.",
    };
  }

  // Related listings alone cannot satisfy the close-pricing evidence target.
  // Continue targeting verified equivalent vehicles when primary pricing peers are scarce.
  if (input.includedCount >= 4 && (input.primaryCompCount ?? input.includedCount) < 4 && !input.nationalDiscoveryAttempted && input.regionsSearched >= 3) {
    return {
      action: "national-discovery",
      title: "Find closer vehicle configurations",
      reason: "There are enough related listings, but not enough close pricing peers. Search nationally for the same trim and configuration rather than adding more loosely related vehicles.",
    };
  }

  // Once national discovery has located inventory, stop guessing at geography.
  // Validate the discovered clusters directly with MarketCheck.
  if (input.nationalRecommendedMarkets > 0) {
    return {
      action: "discovered-markets",
      title: "Verify the strongest national markets",
      reason:
        "Matching inventory was found nationwide. Lot Logic can now verify the best markets with MarketCheck.",
    };
  }

  // If the provider is returning inventory under the wrong model taxonomy,
  // normalize retrieval once before spending calls on more geography.
  if (
    !input.trimRelaxed &&
    (input.modelMismatchCount > 0 || input.hasTaxonomyFallback) &&
    input.usableListings === 0
  ) {
    return {
      action: "broaden-vehicle",
      title: "Improve the vehicle match",
      reason:
        "Lot Logic found possible inventory, but the provider is classifying the vehicle differently. Broaden retrieval once while keeping the final comp rules strict.",
    };
  }

  // Do not blindly walk the country market-by-market. After a meaningful
  // regional sample, national discovery is the higher-information next step.
  if (regionalSearchIsMature && !input.nationalDiscoveryAttempted) {
    return {
      action: "national-discovery",
      title: "Search nationally for matching inventory",
      reason:
        "The regional search is broad enough. Find where matching cars actually exist, then verify those markets instead of guessing at more cities.",
    };
  }

  if (input.includedCount > 0) {
    if (input.unsearchedExpansionMarkets > 0) {
      return {
        action: "expand-geography",
        title: "Check a few more nearby markets",
        reason:
          "The current comp set is useful but still thin. One more regional pass may strengthen it before national discovery.",
      };
    }

    if (!input.nationalDiscoveryAttempted) {
      return {
        action: "national-discovery",
        title: "Search nationally for matching inventory",
        reason:
          "The available regional evidence is still thin. Find where matching inventory is concentrated before searching farther.",
      };
    }

    return {
      action: "manual-review",
      title: "Review the available evidence",
      reason:
        "Lot Logic has exhausted the strongest automatic search paths for this vehicle.",
    };
  }

  if (input.returnedListings === 0) {
    if (input.regionsSearched < 3 && input.unsearchedExpansionMarkets > 0) {
      return {
        action: "expand-geography",
        title: "No close matches found nearby",
        reason:
          "The first search was too narrow to find strong comparisons. You can either have Lot Logic automatically widen your search, or expand the parameters yourself below.",
      };
    }

    if (!input.nationalDiscoveryAttempted) {
      return {
        action: "national-discovery",
        title: "Search nationally for matching inventory",
        reason:
          "Nearby searches found no candidate inventory. Locate matching cars nationwide before spending more MarketCheck calls.",
      };
    }

    return {
      action: "manual-review",
      title: "Confirm the vehicle identity",
      reason:
        "Regional and national searches did not produce usable evidence. Review the vehicle match before searching farther.",
    };
  }

  // Returned inventory that still fails qualification gets one measured
  // geography expansion. After five markets, switch to national discovery.
  if (
    input.usableListings === 0 &&
    input.unsearchedExpansionMarkets > 0 &&
    !regionalSearchIsMature
  ) {
    return {
      action: "expand-geography",
      title: "Look for stronger matches nearby",
      reason:
        "The listings found so far were not close enough to trust. Check the next nearby markets once, then move to national discovery if needed.",
    };
  }

  if (!input.nationalDiscoveryAttempted) {
    return {
      action: "national-discovery",
      title: "Search nationally for matching inventory",
      reason:
        "The regional evidence is not strong enough. Find where matching inventory actually exists before making more regional calls.",
    };
  }

  return {
    action: "manual-review",
    title: "Review the vehicle match",
    reason:
      "Lot Logic has completed the strongest automatic search paths available for this vehicle.",
  };
}

export function describeMarketCheckAttempt(attemptName: string) {
  const value = String(attemptName || "").trim();

  if (!value) return "MarketCheck search";
  if (value.startsWith("vin-match-year-make-model-trim")) {
    return "Exact VIN-based vehicle match";
  }
  if (value.startsWith("vin-match-same-generation")) {
    return "Nearby model years in the same generation";
  }
  if (value.startsWith("exact-year-requested-model")) {
    return "Exact year and model";
  }
  if (value.startsWith("fallback-taxonomy")) {
    return "Normalized provider model classification";
  }
  if (value.startsWith("fallback-model-alias")) {
    return "Provider model alias";
  }
  if (value.startsWith("fallback-model-facet")) {
    return "Provider-discovered model classification";
  }
  if (value.startsWith("same-generation")) {
    return "Nearby model years in the same generation";
  }

  return value.replace(/[-_]+/g, " ");
}
