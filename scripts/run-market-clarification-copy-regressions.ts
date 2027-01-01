import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarketClarification } from "../components/evaluation/market-clarification";
import type { Clarification } from "../lib/decision-engine/clarifications";

const questions: Clarification[] = [{id:"condition",question:"Condition known?",why:"Clarify uncertainty.",basis:"policy-stress",materiality:null,options:[{value:"unknown",label:"I don’t know",guidance:"Uncertainty remains."}]}];
const props = {questions,responses:{condition:"unknown"},onAnswer:()=>{},applied:["Test"],retail:19400,ceiling:16100};
const render = (authoritative:boolean) => renderToStaticMarkup(createElement(MarketClarification,{...props,authoritative}));
assert.doesNotMatch(render(true),/2\.0 preview|existing 1\.0 evaluation/);
assert.match(render(true),/suggested max buy/);
assert.match(render(false),/2\.0 preview/);
assert.match(render(false),/existing 1\.0 evaluation/);
assert.match(render(false),/expected max buy/);
console.log("Market clarification authority and legacy-review copy passed.");
