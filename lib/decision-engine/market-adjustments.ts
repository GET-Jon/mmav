/** Conservative matched-listing differences, not a depreciation curve or causal estimate. */
import { normalizeVehicleText } from "../marketcheck/vehicle-identity";
export type AdjustmentObservation={id:string;year:number;trim:string;region:string;drive:string;fuel:string;configuration:string; mileage:number;price:number;eligible:boolean};
export type ObservedAdjustment={dimension:"year"|"trim";from:string;to:string;amount:number;pairs:number;spread:number};
export function exactTrim(value:string|null|undefined) {
  if(!value||/[/;,]|\bor\b|\bunknown\b|\bunspecified\b|\bother\b/i.test(value))return "";
  return normalizeVehicleText(value);
}
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b);return (s[Math.floor((s.length-1)/2)]+s[Math.ceil((s.length-1)/2)])/2;};
function estimateEdge(rows:AdjustmentObservation[],from:(p:AdjustmentObservation)=>boolean,to:(p:AdjustmentObservation)=>boolean,dimension:ObservedAdjustment["dimension"],fromLabel:string,toLabel:string):ObservedAdjustment|null{
  const a=rows.filter(from),b=rows.filter(to);
  const candidates=a.flatMap(x=>b.filter(y=>x.region===y.region&&x.drive===y.drive&&x.fuel===y.fuel&&x.configuration===y.configuration&&Math.abs(x.mileage-y.mileage)<=10000)
    .map(y=>({x,y,gap:Math.abs(x.mileage-y.mileage)}))).sort((p,q)=>p.gap-q.gap||p.x.id.localeCompare(q.x.id)||p.y.id.localeCompare(q.y.id));
  const used=new Set<string>(),differences:number[]=[],bases:number[]=[];
  for(const {x,y} of candidates){if(used.has(x.id)||used.has(y.id))continue;used.add(x.id);used.add(y.id);differences.push(y.price-x.price);bases.push((x.price+y.price)/2);}
  if(differences.length<3)return null;
  const amount=median(differences),base=median(bases),spread=Math.max(...differences)-Math.min(...differences);
  // Reject unstable comparisons and excessive adjustments rather than inventing a premium.
  if(spread>Math.max(1500,base*.08)||Math.abs(amount)>base*.25)return null;
  if(Math.abs(amount)>500&&differences.filter(d=>Math.sign(d)===Math.sign(amount)).length/differences.length<.8)return null;
  return {dimension,from:fromLabel,to:toLabel,amount:Math.round(amount/100)*100,pairs:differences.length,spread:Math.round(spread)};
}
export function deriveAdjustments(peer:AdjustmentObservation,all:AdjustmentObservation[],targetYear:number,targetTrim:string,yearAllowed:boolean):ObservedAdjustment[]|null{
  if(!peer.eligible||!targetTrim||!peer.trim)return null;
  const rows=all.filter(p=>p.eligible&&p.id!==peer.id&&p.region===peer.region&&p.drive===peer.drive&&p.fuel===peer.fuel&&p.configuration===peer.configuration);
  const result:ObservedAdjustment[]=[];
  // Move year within the same trim, then trim within the target year. No extrapolation.
  if(peer.year!==targetYear){
    if(!yearAllowed)return null;
    const year=estimateEdge(rows,p=>p.year===peer.year&&p.trim===peer.trim,p=>p.year===targetYear&&p.trim===peer.trim,"year",String(peer.year),String(targetYear));
    if(!year)return null;result.push(year);
  }
  if(peer.trim!==targetTrim){
    const trim=estimateEdge(rows,p=>p.year===targetYear&&p.trim===peer.trim,p=>p.year===targetYear&&p.trim===targetTrim,"trim",peer.trim,targetTrim);
    if(!trim)return null;result.push(trim);
  }
  return result;
}
