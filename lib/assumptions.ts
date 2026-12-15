import type { Assumptions } from "@/types/assumptions";
import type { DealerPurchasingProfile } from "./dealer-fit/calculate-profile-fit";

export function normalizePurchasingProfile(input: unknown): DealerPurchasingProfile {
  const p = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const list = (v: unknown) => Array.isArray(v) ? [...new Set(v.filter((s): s is string => typeof s === "string").map(s => s.trim().slice(0,80)).filter(Boolean))].slice(0,100) : [];
  const integer = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : undefined;
  const minYear = integer(p.minYear, 1886, 2100), maxYear = integer(p.maxYear, 1886, 2100);
  return {
    preferredMakes: list(p.preferredMakes),
    excludedMakes: list(p.excludedMakes),
    preferredBodyClasses: list(p.preferredBodyClasses),
    ...(minYear !== undefined && maxYear !== undefined && minYear > maxYear ? {} : {minYear, maxYear}),
    maxMileage: integer(p.maxMileage, 0, 2000000),
  };
}

export const defaultAssumptions: Assumptions = {
  bidSettings: {
    safeBidDiscount: 0,
    stretchBidPremium: 0,
    minimumTargetProfit: 3000,
    highRiskProfitAdd: 0,
    mediumRiskThreshold: 8,
    highRiskThreshold: 18,
    avoidRiskThreshold: 30,
  },

  costDefaults: [
    {
      vehicleType: "Mainstream Car",
      auctionFee: 700,
      transport: 500,
      recon: 0,
      detailAdmin: 350,
      riskReserve: 500,
      targetProfit: 2500,
    },
    {
      vehicleType: "Luxury / German",
      auctionFee: 900,
      transport: 650,
      recon: 0,
      detailAdmin: 500,
      riskReserve: 500,
      targetProfit: 4000,
    },
    {
      vehicleType: "Truck / SUV",
      auctionFee: 800,
      transport: 700,
      recon: 0,
      detailAdmin: 400,
      riskReserve: 500,
      targetProfit: 3500,
    },
    {
      vehicleType: "Performance / Enthusiast",
      auctionFee: 1000,
      transport: 800,
      recon: 0,
      detailAdmin: 600,
      riskReserve: 500,
      targetProfit: 5000,
    },
  ],

  conditionRules: [
    {
      category: "Wear Items",
      name: "Needs Tires",
      riskPoints: 15,
      reserveAdd: 800,
      avoidFlag: false,
    },
    {
      category: "Wear Items",
      name: "Needs Brakes",
      riskPoints: 15,
      reserveAdd: 700,
      avoidFlag: false,
    },
    {
      category: "Mechanical",
      name: "Warning Light",
      riskPoints: 25,
      reserveAdd: 900,
      avoidFlag: false,
    },
    {
      category: "Mechanical",
      name: "Mechanical Concern",
      riskPoints: 35,
      reserveAdd: 1500,
      avoidFlag: true,
    },
    {
      category: "History / Disclosure",
      name: "Accident History",
      riskPoints: 40,
      reserveAdd: 1500,
      avoidFlag: false,
    },
    {
      category: "History / Disclosure",
      name: "Poor Disclosure",
      riskPoints: 25,
      reserveAdd: 1000,
      avoidFlag: false,
    },
    {
      category: "History / Disclosure",
      name: "Structural Announcement",
      riskPoints: 50,
      reserveAdd: 3000,
      avoidFlag: true,
    },
  ],

  auctionFeeRules: [
    {
      auctionSite: "ACV",
      minBid: 0,
      maxBid: 9999,
      fee: 550,
    },
    {
      auctionSite: "ACV",
      minBid: 10000,
      maxBid: 24999,
      fee: 750,
    },
    {
      auctionSite: "ACV",
      minBid: 25000,
      maxBid: 49999,
      fee: 950,
    },
    {
      auctionSite: "Manheim",
      minBid: 0,
      maxBid: 9999,
      fee: 600,
    },
    {
      auctionSite: "Manheim",
      minBid: 10000,
      maxBid: 24999,
      fee: 800,
    },
    {
      auctionSite: "Private Party",
      minBid: 0,
      maxBid: 9999999,
      fee: 0,
    },
  ],

  compSettings: {
    mileageAdjustmentPerThousand: 125,
    maxMileageAdjustmentDollars: 5000,
    maxMileageAdjustmentPercentOfAsk: 0.2,
    fastSaleDiscount: 0.03,
    minimumQualityScore: 55,
    minimumCompsForMediumConfidence: 4,
    minimumCompsForHighConfidence: 8,
    maxSpreadForHighConfidence: 0.15,
  },

  vehicleClassificationRules: [
    {
      name: "EV / Hybrid",
      matchType: "fuel",
      matchValues: ["electric", "hybrid", "ev", "phev"],
      costProfile: "EV / Hybrid",
      priority: 50,
      enabled: true,
    },
    {
      name: "Performance / Enthusiast",
      matchType: "model",
      matchValues: [
        "911",
        "amg",
        "m3",
        "m4",
        "m5",
        "rs",
        "s4",
        "s5",
        "type r",
        "corvette",
        "lotus",
        "gt",
        "turbo",
      ],
      costProfile: "Performance / Enthusiast",
      priority: 40,
      enabled: true,
    },
    {
      name: "Truck / SUV",
      matchType: "model",
      matchValues: [
        "f-150",
        "silverado",
        "sierra",
        "ram",
        "tacoma",
        "tundra",
        "4runner",
        "tahoe",
        "suburban",
        "wrangler",
        "bronco",
        "expedition",
        "sequoia",
      ],
      costProfile: "Truck / SUV",
      priority: 30,
      enabled: true,
    },
    {
      name: "Luxury / German",
      matchType: "make",
      matchValues: [
        "audi",
        "bmw",
        "mercedes",
        "mercedes-benz",
        "porsche",
        "land rover",
        "jaguar",
        "volvo",
        "lexus",
      ],
      costProfile: "Luxury / German",
      priority: 20,
      enabled: true,
    },
    {
      name: "Older / High-Mile",
      matchType: "ageMileage",
      matchValues: ["10 years", "120000 miles"],
      costProfile: "Older / High-Mile",
      priority: 60,
      enabled: true,
    },
  ],

  regionalMarkets: [
    {
      market: "Charleston",
      zip: "29412",
      order: 1,
      enabled: true,
    },
    {
      market: "Columbia",
      zip: "29201",
      order: 2,
      enabled: true,
    },
    {
      market: "Charlotte",
      zip: "28202",
      order: 3,
      enabled: true,
    },
    {
      market: "Raleigh",
      zip: "27601",
      order: 4,
      enabled: false,
    },
    {
      market: "Atlanta",
      zip: "30303",
      order: 5,
      enabled: true,
    },
    {
      market: "Savannah",
      zip: "31401",
      order: 6,
      enabled: true,
    },
    {
      market: "Jacksonville",
      zip: "32202",
      order: 7,
      enabled: false,
    },
  ],
};


function finiteNumberOrDefault(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeAssumptions(input: unknown): Assumptions {
  const candidate =
    input && typeof input === "object"
      ? (input as Partial<Assumptions>)
      : {};

  const compSettings: Partial<Assumptions["compSettings"]> =
    candidate.compSettings && typeof candidate.compSettings === "object"
      ? candidate.compSettings
      : {};

  return {
    purchasingProfile: normalizePurchasingProfile(candidate.purchasingProfile),
    bidSettings: {
      ...defaultAssumptions.bidSettings,
      ...(candidate.bidSettings || {}),
    },
    costDefaults:
      Array.isArray(candidate.costDefaults) && candidate.costDefaults.length
        ? candidate.costDefaults
        : defaultAssumptions.costDefaults,
    conditionRules:
      Array.isArray(candidate.conditionRules) && candidate.conditionRules.length
        ? candidate.conditionRules
        : defaultAssumptions.conditionRules,
    auctionFeeRules:
      Array.isArray(candidate.auctionFeeRules) && candidate.auctionFeeRules.length
        ? candidate.auctionFeeRules
        : defaultAssumptions.auctionFeeRules,
    compSettings: {
      mileageAdjustmentPerThousand: finiteNumberOrDefault(
        compSettings.mileageAdjustmentPerThousand,
        defaultAssumptions.compSettings.mileageAdjustmentPerThousand,
      ),
      maxMileageAdjustmentDollars: finiteNumberOrDefault(
        compSettings.maxMileageAdjustmentDollars,
        defaultAssumptions.compSettings.maxMileageAdjustmentDollars,
      ),
      maxMileageAdjustmentPercentOfAsk: finiteNumberOrDefault(
        compSettings.maxMileageAdjustmentPercentOfAsk,
        defaultAssumptions.compSettings.maxMileageAdjustmentPercentOfAsk,
      ),
      fastSaleDiscount:
        typeof compSettings.fastSaleDiscount === "number"
          ? compSettings.fastSaleDiscount
          : defaultAssumptions.compSettings.fastSaleDiscount,
      minimumQualityScore: finiteNumberOrDefault(
        compSettings.minimumQualityScore,
        defaultAssumptions.compSettings.minimumQualityScore,
      ),
      minimumCompsForMediumConfidence: finiteNumberOrDefault(
        compSettings.minimumCompsForMediumConfidence,
        defaultAssumptions.compSettings.minimumCompsForMediumConfidence,
      ),
      minimumCompsForHighConfidence: finiteNumberOrDefault(
        compSettings.minimumCompsForHighConfidence,
        defaultAssumptions.compSettings.minimumCompsForHighConfidence,
      ),
      maxSpreadForHighConfidence:
        typeof compSettings.maxSpreadForHighConfidence === "number"
          ? compSettings.maxSpreadForHighConfidence
          : defaultAssumptions.compSettings.maxSpreadForHighConfidence,
    },
    regionalMarkets:
      Array.isArray(candidate.regionalMarkets) && candidate.regionalMarkets.length
        ? candidate.regionalMarkets
        : defaultAssumptions.regionalMarkets,
    vehicleClassificationRules:
      Array.isArray(candidate.vehicleClassificationRules) &&
      candidate.vehicleClassificationRules.length
        ? candidate.vehicleClassificationRules
        : defaultAssumptions.vehicleClassificationRules,
  };
}
