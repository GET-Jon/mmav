import type { MarketComp } from "../../types/comps";

const US_STATES = new Set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "));

/** Provider-reported seller geography. MarketCheck's region/regionZip describe
 * its retrieval center, not necessarily the seller. Auto.dev uses seller
 * geography for those fields, so neither field is a consistent location source.
 * Missing details remain unknown; don't infer location from a search label. */
export function reportedSellerState(comp: MarketComp): string | null {
  const raw = comp.marketCheckDetails?.state;
  const state = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  return state && US_STATES.has(state) ? state : null;
}

export function reportedSellerCity(comp: MarketComp): string | null {
  const raw = comp.marketCheckDetails?.city;
  const city = typeof raw === "string" ? raw.trim().toLowerCase().replace(/\s+/g, " ") : "";
  const state = reportedSellerState(comp);
  if (!state || !city || !/[a-z]/.test(city) || /^(unknown|national|n\/?a|none|other|not available|unspecified|-)$/.test(city)) return null;
  return city + ", " + state;
}

/** Only MarketCheck rows carry a consistent search-center ZIP. Auto.dev's
 * regionZip is the seller ZIP, and unidentified sources are not search areas. */
export function retrievalCenter(comp: MarketComp): string | null {
  const zip = typeof comp.regionZip === "string" ? comp.regionZip.trim() : "";
  return typeof comp.source === "string" && /^marketcheck(?:\/api)?$/i.test(comp.source.trim()) && /^\d{5}$/.test(zip) ? zip : null;
}
