import assert from "node:assert/strict";
import {fetchMarketSearchJson} from "../lib/market-search-response";
async function run(){
  let calls=0;
  const init={method:"POST",body:JSON.stringify({searchOperationId:"same-operation"})};
  const result=await fetchMarketSearchJson("/test",init,async (_url,options)=>{
    assert.equal(options,init);
    return ++calls===1?new Response("busy",{status:429,headers:{"Retry-After":"1"}}):Response.json({comps:[]});
  },async ms=>{assert.equal(ms,1000);});
  assert.equal(calls,2);assert.deepEqual(result.data,{comps:[]});
  calls=0;
  await assert.rejects(fetchMarketSearchJson("/test",init,async()=>{calls++;return new Response("<HTML>secret</HTML>",{status:502});}),e=>e instanceof Error&&e.message.includes("HTTP 502")&&!e.message.includes("secret"));
  assert.equal(calls,1);
  calls=0;
  const denied=await fetchMarketSearchJson("/test",init,async()=>{calls++;return Response.json({error:"Denied"},{status:403});});
  assert.equal(denied.response.status,403);assert.equal(calls,1);
  calls=0;
  await assert.rejects(fetchMarketSearchJson("/test",init,async()=>{calls++;throw Error("private upstream URL");}),/Search connection interrupted/);
  assert.equal(calls,1);
  calls=0;
  await fetchMarketSearchJson("/test",init,async()=>{calls++;return Response.json({error:"Busy"},{status:503,headers:{"Retry-After":"1"}});},async()=>{});
  assert.equal(calls,2);
  console.log("Market search response regressions passed");
}
void run().catch(e=>{console.error(e);process.exitCode=1;});
