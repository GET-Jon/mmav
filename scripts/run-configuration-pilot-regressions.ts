/** Replay the private CR-V pilot snapshot supplied as a command argument; no provider calls. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {replayReview} from "../lib/decision-engine/review-snapshot";
const path=process.argv[2];
assert.ok(path,"Pass the frozen 2019 CR-V pilot snapshot");
const {input,output}=JSON.parse(readFileSync(path,"utf8"));
const replay=replayReview(input);
assert.equal(input.market.comps.length,39);
assert.equal(replay.marketV2.count,24);
assert.equal(replay.marketV2.closeCount,11);
assert.equal(replay.marketV2.confidence,"Medium");
assert.equal(replay.marketV2.retail,20600);
assert.equal(replay.comparison.result.expectedCeiling,15300);
assert.equal(replay.comparison.result.adverseCeiling,13200);
assert.equal(replay.legacySummary.primaryCompCount,output.legacySummary.primaryCompCount);
assert.equal(replay.legacySummary.fastSaleTarget,output.legacySummary.fastSaleTarget);
assert.ok(replay.marketV2.peers.filter(p=>p.close).every(p=>p.notes.some(n=>n.includes("inferred"))));
console.log("Frozen CR-V pilot passed: 11 qualified peers, unchanged expected retail, stronger confidence.");
