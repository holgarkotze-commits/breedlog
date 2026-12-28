import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { createServer } from "node:http";
import { registerRoutes } from "../server/routes";
import { storage } from "../server/storage";
import { guideReport } from "../server/guide-analytics";
import { guideIds, guides } from "../shared/guides";
import { readFileSync } from "node:fs";

test("both guides are real local PDFs with native save support", () => {
  const plugin = readFileSync("android/app/src/main/java/com/stitchworx/breedlog/BreedLogGuidesPlugin.java", "utf8");
  for (const id of guideIds) {
    const path = guides[id].path;
    const pdf = readFileSync("client/public" + path);
    assert.equal(pdf.subarray(0,5).toString(), "%PDF-");
    assert.match(pdf.subarray(-64).toString(), /%%EOF\s*$/);
    assert.ok(plugin.includes('"' + path + '"'));
  }
});

test("guide requests are anonymous or session-bound, never self-declared customers", async () => {
  assert.equal(process.env.USE_IN_MEMORY_STORAGE, "1");
  const savedPin = process.env.ADMIN_PIN;
  process.env.ADMIN_PIN = "819267";
  const app = express();
  app.use(express.json());
  const server = createServer(app);
  await registerRoutes(server, app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as {port:number}).port;
  const admin = base + "/api/admin/guide-analytics";
  const headers = {Authorization: "AdminPin " + process.env.ADMIN_PIN};
  const record = (payload: object, cookie = "", origin = base) => fetch(base+"/api/guide-downloads", {
    method:"POST", headers:{"Content-Type":"application/json", cookie, origin}, body: JSON.stringify(payload),
  });
  const report = async () => {
    const r = await fetch(admin, {headers});
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") || "", /no-store/);
    return r.json();
  };
  try {
    assert.equal((await fetch(admin)).status,403);
    assert.equal((await record({guide:"tour",accountId:"fake",email:"fake@example.test"})).status,400);
    assert.equal((await record({guide:"trial"})).status,400);
    assert.equal((await record({guide:"tour"},"","https://foreign.example")).status,403);
    assert.equal((await record({guide:"manual"})).status,204);
    const signup = await fetch(base + "/api/auth/register", {
      method: "POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({email:"guides@example.test",password:"Synthetic-local-only-pass",acceptedTerms:true}),
    });
    assert.equal(signup.status,201);
    const cookie = signup.headers.get("set-cookie")!.split(";")[0];
    const {profile} = await signup.json();
    assert.equal((await fetch(admin,{headers:{cookie}})).status,403);
    const requests = await Promise.all([record({guide:"tour"},cookie),record({guide:"tour"},cookie)]);
    assert.deepEqual(requests.map(r=>r.status), [204,204]);
    const stats = await report();
    assert.deepEqual(stats.totals, {tour:2, manual:1});
    assert.deepEqual(stats.anonymous, {tour:0,manual:1});
    assert.equal(stats.free.length,1);
    assert.equal(stats.free[0].email,"guides@example.test");
    assert.equal(stats.free[0].tour,2);
    assert.deepEqual(stats.paid,[]);
    assert.equal(JSON.stringify(stats).includes(profile.workspaceUserId),false);
    await storage.purgeManagedAccount(profile.accountId);
    assert.deepEqual((await report()).free,[]);
  } finally {
    server.closeAllConnections();
    server.close();
    if (savedPin === undefined) delete process.env.ADMIN_PIN;
    else process.env.ADMIN_PIN = savedPin;
  }
});

test("paid customers require current matching PayToday evidence even without downloads", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  const ent = {accountId:"flock", planId:"premium", paymentOrderId:"order", subscriptionId:"order", source:"billing_event",
    status:"active",paidUntil:"2026-04-01T00:00:00.000Z",billingPeriod:"monthly"};
  const sub = {accountId:"flock", provider:"paytoday",planId:"premium",status:"active",subscriptionId:"order",
    currentPeriodStart:"2026-03-01T00:00:00.000Z",currentPeriodEnd:ent.paidUntil,billingPeriod:"monthly"};
  const account = {workspace:"flock",email:"paid@example.test",master:false,entitlement:JSON.stringify(ent),subscription:JSON.stringify(sub)};
  const positive = guideReport([account],undefined,now);
  assert.equal(positive.paid[0].membership?.period,"monthly");
  assert.deepEqual(positive.free,[]);
  const downloads = {tour:1,manual:0,last:now};
  const withDownload = guideReport([{...account,downloads}],undefined,now);
  assert.equal(withDownload.paid.length,1);
  assert.deepEqual(withDownload.free,[]);
  for (const override of [{master:true},{subscription:"{"},{entitlement:null},
    ...[{status:"refunded"},{source:"internal_test"},{source:"manual_admin"},{paymentOrderId:"wrong"}]
      .map(fields=>({entitlement:JSON.stringify({...ent,...fields})})),
    ...[{provider:"test-provider"},{status:"refunded"},{status:"pending"},{accountId:"other"}]
      .map(fields=>({subscription:JSON.stringify({...sub,...fields})}))]) {
    assert.deepEqual(guideReport([{...account,...override}],undefined,now).paid,[]);
  }
  const expired = guideReport([{...account,downloads}],undefined,new Date("2026-05-01"));
  assert.equal(expired.free.length,1);
  assert.equal(expired.paid.length,0);
});
