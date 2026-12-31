import assert from "node:assert/strict";
import {verifyMissingEngineEvidence} from "../lib/marketcheck/identity-evidence";
import {estimateMarket} from "../lib/decision-engine/market-v2";
import {defaultAssumptions} from "../lib/assumptions";
import type {MarketComp} from "../types/comps";
const target={year:2019,make:"Toyota",model:"Camry",trim:"XSE",drivetrain:"2wd",fuelType:"gasoline",cylinders:4};
const comps:MarketComp[]=Array.from({length:12},(_,i)=>({id:String(i),included:true,source:"Auto.dev",distance:0,year:2019,model:"Camry",trim:"XSE",mileage:117000+i*100,askingPrice:18800+i*100,qualityScore:80,equivalenceTier:"near",autoIncludeEligible:true,equivalenceReasons:["drivetrain specificity incomplete: 2wd vs fwd","independently sourced Auto.dev retail listing"],marketCheckDetails:{vin:"4T1B61HK0KU"+String(i).padStart(6,"0"),fuelType:"gasoline",drivetrain:"FWD"}}));
async function main(){
 const called:string[]=[];
 const result=await verifyMissingEngineEvidence(comps,target,117000,async vin=>{
   called.push(vin);const i=Number(vin.slice(-6));
   if(i===3)return null;
   return {year:2019,make:"Toyota",model:i===2?"Corolla":"Camry",trim:"XSE",bodyType:"Sedan",drivetrain:"FWD",fuelType:"gasoline",doors:4,cylinders:i===1?6:4};
 });
 assert.equal(called.length,8);assert.equal(result.verified,6);
 assert.equal(result.comps[2].marketCheckDetails?.cylinders,undefined);
 assert.equal(result.comps[3].marketCheckDetails?.cylinders,undefined);
 assert.equal(result.comps[8].marketCheckDetails?.cylinders,undefined);
 const estimate=estimateMarket({comps:result.comps,make:"Toyota",model:"Camry",year:2019,mileage:117000,trim:"XSE",drive:"2wd",fuel:"gasoline",cylinders:4,assumptions:defaultAssumptions});
 assert.equal(estimate.closeCount,5);assert.ok(!estimate.peers.some(p=>p.id==="1"));
 const failed=await verifyMissingEngineEvidence(comps,target,117000,async()=>{throw Error("offline");});
 assert.equal(failed.verified,0);assert.deepEqual(failed.comps,comps);
 console.log("Bounded VIN enrichment, provenance, conflicting engine, wrong model, timeout/failure and unresolved-evidence safeguards passed.");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
