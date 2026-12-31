// Explicit short provider backoff only. Never automatically replay an ambiguous
// gateway or network failure: the original paid request may still be running.
export async function fetchMarketSearchJson(url:string,init:RequestInit,fetcher:typeof fetch=fetch,wait:(ms:number)=>Promise<void>=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
  let response:Response;
  try {
    response=await fetcher(url,init);
    const retry=response.headers.get("retry-after");
    if ([429,503].includes(response.status)&&retry!==null&&/^\d+$/.test(retry)&&Number(retry)<=2) {
      await wait(Number(retry)*1000);
      response=await fetcher(url,init);
    }
  } catch {
    throw new Error("Search connection interrupted. Existing listings are preserved; retry when ready.");
  }
  let data;
  try {
    data=await response.json();
  } catch {
    throw new Error(`Search service returned an unreadable response (HTTP ${response.status}). Existing listings are preserved.`);
  }
  if (!data||typeof data!=="object"||Array.isArray(data)) throw new Error("Search service returned an invalid response.");
  return {response,data};
}
