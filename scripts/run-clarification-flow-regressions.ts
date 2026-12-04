import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayReview, type ReviewInput} from "../lib/decision-engine/review-snapshot";
const file=process.argv[2];
assert.ok(file,"Supply frozen F-150 benchmark");
const {input}=JSON.parse(readFileSync(file,"utf8")) as {input:ReviewInput};
const baseline=replayReview(input);
const original=JSON.stringify(input);
const q=baseline.questions.find(q=>q.id==="trim");
assert.ok(q);
const xlt=q.options.find(o=>o.value==="xlt");
const limited=q.options.find(o=>o.value==="limited");
assert.ok(xlt&&limited);
const run=(value:string)=>replayReview({...input,clarificationMode:"applied-v1",clarificationResponses:{trim:value}});
const unknown=run("unknown");
assert.deepEqual(unknown.snapshot,baseline.snapshot);
assert.deepEqual(run("invalid").snapshot,baseline.snapshot);
assert.deepEqual(run("other").snapshot,baseline.snapshot);
assert.deepEqual(replayReview({...input,clarificationResponses:{trim:"limited"}}).snapshot,baseline.snapshot,"Historical exploratory responses are not applied retroactively");
for(const option of [xlt,limited]){
 const r=run(option.value);
 assert.equal(r.marketV2.count,option.count);
 assert.equal(r.marketV2.confidence,"Low");
 assert.equal(r.clarificationResponses.trim,option.value);
 assert.ok(r.clarificationApplied.length===1);
 assert.deepEqual(r.legacySummary,baseline.legacySummary);
 assert.deepEqual(r.snapshot,JSON.parse(JSON.stringify(r.snapshot)));
 console.log(option.label,JSON.stringify({count:r.marketV2.count,retail:r.snapshot.retail,expectedCeiling:r.snapshot.decision.expectedCeiling,adverseCeiling:r.snapshot.decision.adverseCeiling}));
}
assert.ok(run("limited").snapshot.retail!>run("xlt").snapshot.retail!);
assert.deepEqual(JSON.stringify(input),original);
console.log("Clarification flow: unanswered, unknown, invalid, other, historical, and confirmed choices passed.");
const conditionInput:ReviewInput={...input,decision:{...input.decision,valuation:{...input.decision.valuation,currentBid:10000},condition:{...input.decision.condition,status:"unknown",reviewed:false,materialRisk:false,riskGrade:"Low"}}};
const c0=replayReview(conditionInput);
if(c0.questions.some(q=>q.id==="condition")){
 const confirmed=replayReview({...conditionInput,clarificationMode:"applied-v1",clarificationResponses:{condition:"clear"}});
 assert.equal(confirmed.v2Input.condition.status,"clear");
 assert.deepEqual(confirmed.v2Input.valuation.costs,c0.v2Input.valuation.costs);
 assert.ok(confirmed.snapshot.decision.adverseCeiling!>=c0.snapshot.decision.adverseCeiling!);
}
const conflictInput={...input,clarificationContext:{reportedFuel:"Diesel"}};
const conflicting=replayReview(conflictInput);
assert.ok(conflicting.questions.some(q=>q.id==="fuel"));
assert.deepEqual(replayReview({...conflictInput,clarificationMode:"applied-v1",clarificationResponses:{fuel:"diesel"}}).snapshot,conflicting.snapshot,"Conflicting fuel must be corrected and searched; never reuse wrong powertrain pricing");
