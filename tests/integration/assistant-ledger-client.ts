import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { AccountingDenied, assistantClientBucket, consumeContinuation, reserveCall, settleCall } from "../../src/lib/assistant/accounting.server";

test("the service-only accounting client fails closed and keeps missing counters unknown", async () => {
  process.env.SUPABASE_URL = "http://localhost:8080";
  process.env.SUPABASE_SECRET_KEY = "test-only-ledger-secret";
  const oldFetch = global.fetch;
  const calls: Array<Record<string,unknown>> = [];
  let response: unknown = {ok:true};
  global.fetch = async (url,options) => {
    assert.match(String(url),/^http:\/\/localhost:8080\/rest\/v1\/rpc\/citysight_assistant_/);
    calls.push(JSON.parse(String(options?.body)));
    return Response.json(response);
  };
  try {
    const sessionId=randomUUID(), turnId=randomUUID(), requestId=randomUUID();
    const request=(ip:string)=>new Request("https://test.invalid",{headers:{"x-vercel-forwarded-for":ip,"x-forwarded-for":"203.0.113.2"}});
    process.env.VERCEL="0";
    const clientId=assistantClientBucket(request("192.0.2.1"));
    assert.match(clientId,/^[0-9a-f]{64}$/);
    assert.equal(clientId,assistantClientBucket(request("192.0.2.2")));
    process.env.VERCEL="1";
    assert.notEqual(assistantClientBucket(request("192.0.2.1")),assistantClientBucket(request("192.0.2.2")));
    const params={sessionId,clientId,turnId,requestId,maxInputTokens:100,maxOutputTokens:450};
    assert.deepEqual(await reserveCall(params),{reservationId:requestId});
    assert.equal(calls.at(-1)?.p_turn,turnId);
    await settleCall({reservationId:requestId,inputTokens:100,outputTokens:NaN});
    assert.equal(calls.at(-1)?.p_output,null);
    response={ok:false,reason:"budget"};
    await assert.rejects(()=>reserveCall(params),(e:unknown)=>e instanceof AccountingDenied && e.status===429 && e.reason==="budget");
    response={ok:"true"};
    await assert.rejects(()=>reserveCall(params),(e:unknown)=>e instanceof AccountingDenied && e.status===503);
    global.fetch=async()=>{throw new Error("private upstream error")};
    await assert.rejects(()=>reserveCall(params),(e:unknown)=>e instanceof AccountingDenied && !e.message.includes("upstream"));
    await assert.rejects(()=>consumeContinuation(sessionId,requestId,Infinity),(e:unknown)=>e instanceof AccountingDenied && e.reason==="expired");
  } finally { global.fetch = oldFetch; }
});
