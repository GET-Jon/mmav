import { normalizeVehicleText } from "../marketcheck/vehicle-identity";
import type { MarketComp } from "../../types/comps";
export type ConfirmedConfiguration = { trim?: string; cab?: string; bed?: string };
/** Only explicit listing labels count. Absence is uncertainty, not a match. */
export function compareConfirmedPickupConfiguration(target:ConfirmedConfiguration,comp:MarketComp) {
  const description=[comp.marketCheckDetails?.heading,comp.marketCheckDetails?.bodyType,comp.model].filter(Boolean).join(" ");
  const text=normalizeVehicleText(description);
  const cab=/\b(?:supercrew|crew cab|double cab|crewmax|mega cab)\b/.test(text)?"crew":/\b(?:supercab|extended cab|access cab|king cab|quad cab)\b/.test(text)?"extended":/\b(?:regular cab|single cab|standard cab)\b/.test(text)?"regular":null;
  const beds=[...description.matchAll(/\b(\d(?:\.\d+)?)\s*(?:ft\b|foot\b|feet\b|')\s*(?:bed\b|box\b)/gi)].map(m=>Number(m[1]));
  const bed=beds.length===1?beds[0]:null;
  return {conflict:!!(target.cab&&cab&&target.cab!==cab||target.bed&&bed!==null&&Math.abs(Number(target.bed)-bed)>.1),unverified:!!(target.cab&&!cab||target.bed&&bed===null)};
}
