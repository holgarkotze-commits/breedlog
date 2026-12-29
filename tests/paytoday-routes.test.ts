import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import { registerRoutes } from "../server/routes";
import { storage, InMemoryStorage } from "../server/storage";
import { registerPayTodayReturns, createAnnualCheckout } from "../server/paytoday-routes";
import { fixture } from "./helpers/paytoday-fixture";
import { buyer, selection, sharedShop } from "./helpers/paytoday-shared";

test("real HTTP routes reject unavailable payments, forged callbacks and cross-product webhooks", async t => {
  process.env.BILLING_WEBHOOK_SECRET = "fixture-webhook-secret";
  const app = express();
  app.use(express.json({ verify(req, _res, buffer) { (req as any).rawBody = buffer; } }));
  const server = createServer(app);
  await registerRoutes(server, app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const headers = (who: string) => ({
    "Content-Type": "application/json", "x-test-user-id": who, "x-test-device-id": who,
  });
  const post = (path: string, body: any, who = "paytoday-route-owner") => fetch(base + path, {
    method: "POST", headers: headers(who), body: JSON.stringify(body),
  });
  try {
    await t.test("no contract: checkout and return are unavailable, no activation", async () => {
      const message = "Annual payments are not available yet. You can keep using the Free plan.";
      const checkout = await post("/api/billing/checkout-session", { provider: "paytoday", productCode: "premium_annual" });
      assert.equal(checkout.status, 503);
      assert.equal((await checkout.json()).message, message);
      const response = await fetch(base + "/api/billing/paytoday/return?order=BREEDLOG-" + "A".repeat(32) + "&status=success&token=forged",
        { headers: headers("paytoday-route-owner") });
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.message, message);
      assert.ok(!JSON.stringify(body).includes("forged"));
      const reconcile = await post("/api/billing/paytoday/reconcile", { order: "BREEDLOG-" + "A".repeat(32) });
      assert.equal(reconcile.status, 503);
      assert.equal((await reconcile.json()).message, message);
      assert.equal(await storage.getSystemSetting("commercial:entitlement:paytoday-route-owner"), undefined);
    });
    await t.test("generic webhook rejects PayToday and other product/merchant payloads even if signed", async () => {
      for (const [provider, extra] of [
        ["paytoday", {}], ["fmd", {}], ["test-provider", { provider: "paytoday" }],
        ["test-provider", { product: "FMD-KIT" }], ["test-provider", { metadata: { merchant: "fmd" } }],
        ["test-provider", { metadata: { productCode: "fmd_annual" } }],
      ] as const) {
        const body = JSON.stringify({ providerEventId: "forged-event", accountId: "paytoday-route-owner",
          eventType: "subscription.created", planId: "premium", ...extra });
        const response = await fetch(base + "/api/billing/webhook/" + provider, {
          method: "POST", body, headers: { "Content-Type": "application/json",
            "X-BreedLog-Signature": createHmac("sha256", "fixture-webhook-secret").update(body).digest("hex") },
        });
        assert.equal(response.status, 403);
      }
      for (const extra of [{ productCode: "fmd_kit" }, { merchant: "other-product" }, { currency: "ZAR" }]) {
        const body = JSON.stringify({ providerEventId: "unknown-product-fields", accountId: "paytoday-route-owner",
          eventType: "subscription.created", planId: "premium", ...extra });
        const response = await fetch(base + "/api/billing/webhook/test-provider", {
          method: "POST", body, headers: { "Content-Type": "application/json",
            "X-BreedLog-Signature": createHmac("sha256", "fixture-webhook-secret").update(body).digest("hex") },
        });
        assert.equal(response.status, 400, "unknown product/merchant/currency fields must never be silently discarded");
      }
      assert.equal(await storage.getSystemSetting("commercial:entitlement:paytoday-route-owner"), undefined);
    });
    await t.test("test checkout completion cannot operate on another tenant's session", async () => {
      const r = await post("/api/billing/checkout-session", { productCode: "premium_annual" });
      assert.equal(r.status, 201);
      const checkout = await r.json();
      assert.equal((await post("/api/billing/test/checkout/" + checkout.sessionId + "/complete", {}, "paytoday-route-attacker")).status, 404);
      assert.equal(await storage.getSystemSetting("commercial:entitlement:paytoday-route-owner"), undefined);
      assert.equal((await post("/api/billing/test/checkout/" + checkout.sessionId + "/complete", {})).status, 200);
    });
    await t.test("anonymous reconciliation is denied", async () => {
      const r = await fetch(base + "/api/billing/paytoday/reconcile", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      assert.equal(r.status, 401);
    });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("public signup can only purchase the listed annual NAD offer with an installed test verifier", async () => {
  const shop = sharedShop(storage.paymentTransaction);
  const app = express();
  app.use(express.json());
  const server = createServer(app);
  await registerRoutes(server, app, shop.service);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + (server.address() as any).port;
  let cookie = "";
  const request = (path: string, body?: object) => fetch(base + path, {
    method: body ? "POST" : "GET", body: body && JSON.stringify(body),
    headers: { Cookie: cookie, "Content-Type": "application/json" },
  });
  try {
    const payload = { ...selection, provider: "paytoday", contact: buyer };
    const checkout = "/api/billing/checkout-session";
    assert.equal((await request(checkout, payload)).status, 401);
    const signup = await request("/api/auth/register", { email: "shop@test.example", password: "fixture-only-password",
      acceptedTerms: true });
    assert.equal(signup.status, 201);
    cookie = signup.headers.get("set-cookie")!.split(";")[0];
    const profile = await signup.json();
    assert.equal(profile.billingAvailable, true);
    const nad = await (await request("/api/billing/catalog?currency=NAD")).json();
    assert.equal(nad.provider, "paytoday");
    assert.deepEqual(nad.products.filter((p: any) => p.checkoutEnabled).map((p: any) => p.productCode), ["premium_annual"]);
    const zar = await (await request("/api/billing/catalog?currency=ZAR")).json();
    assert.equal(zar.pricing.checkoutEnabled, false);
    assert.ok(zar.products.every((p: any) => p.checkoutEnabled === false));
    assert.equal((await request(checkout, { ...payload, provider: "test-provider" })).status, 403);
    assert.equal((await request("/api/ai/ask", {})).status, 403);
    assert.equal((await request(checkout, { ...payload, merchant: "other" })).status, 400);
    assert.equal((await request(checkout, { ...payload, productCode: "premium_monthly" })).status, 409);
    assert.equal((await request(checkout, { ...payload, currency: "ZAR" })).status, 409);
    assert.equal(shop.creates.length, 0);
    const opened = await request(checkout, payload);
    assert.equal(opened.status, 201);
    assert.equal(opened.headers.get("cache-control"), "no-store");
    const result = await opened.json();
    assert.deepEqual(Object.keys(result).sort(), ["checkoutUrl", "orderId", "status"]);
    assert.equal(shop.creates.length, 1);
    const catalog = await request("/api/billing/catalog?currency=NAD");
    assert.match(catalog.headers.get("cache-control")!, /no-store/);
    assert.equal((await catalog.json()).pendingOrder, result.orderId);
    const payment = [...shop.intents.values()][0].data.intent;
    payment.transaction_status = "pending";
    const callbackPath = "/api/billing/paytoday/return?order=" + result.orderId + "&status=success&token=forged";
    for (const session of ["", cookie]) {
      const browser = await fetch(base + callbackPath, { headers: { Cookie: session, Accept: "text/html" }, redirect: "manual" });
      assert.equal(browser.status, 303);
      assert.equal(browser.headers.get("location"), "/settings#premium");
      assert.equal(browser.headers.get("referrer-policy"), "no-referrer");
    }
    assert.equal(shop.lookups.length, 1, "anonymous browser must not call the gateway");
    const callback = await request(callbackPath);
    assert.equal((await callback.json()).status, "pending");
    payment.transaction_status = "success";
    const paid = await request("/api/billing/paytoday/reconcile", { order: result.orderId, token: "forged" });
    assert.equal((await paid.json()).status, "paid");
    assert.equal((await (await request("/api/billing/catalog?currency=NAD")).json()).pendingOrder, null);
    const subscription = await (await request("/api/billing/subscription")).json();
    assert.equal(subscription.entitlement.planId, "premium");
    assert.equal(subscription.subscription.paymentOrderId, result.orderId);
    const cancelled = await request("/api/billing/subscription/cancel", {});
    assert.equal((await cancelled.json()).cancelAtPeriodEnd, true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("protected return handler ignores forged browser success and uses only stored intent", async () => {
  const store = new InMemoryStorage(), f = fixture(store.paymentTransaction), order = await f.create();
  f.edit(p => { p.intent.transaction_status = "pending"; });
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { (req as any).deviceAuth = { userId: f.workspace }; next(); });
  registerPayTodayReturns(app, (_req, _res, next) => next(), f.service);
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  try {
    let r = await fetch(base + "/api/billing/paytoday/return?order=" + order.orderId + "&status=success&payment_intent_token=FORGED");
    assert.equal(r.status, 200); assert.equal((await r.json()).status, "pending");
    assert.equal(await store.getSystemSetting("commercial:entitlement:" + f.workspace), undefined);
    assert.ok(!f.calls.some(c => c.url.includes("FORGED")));
    assert.equal(r.headers.get("cache-control"), "no-store");
    f.edit(p => { p.intent.transaction_status = "success"; });
    r = await fetch(base + "/api/billing/paytoday/reconcile", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: order.orderId, token: "FORGED", amount: 1, status: "failed" }),
    });
    assert.equal(r.status, 200);
    const body = await r.text();
    assert.ok(!body.includes("secret") && !body.includes("token")); assert.equal(JSON.parse(body).status, "paid");
    await assert.rejects(() => createAnnualCheckout(f.service, f.workspace, {
      provider: "paytoday", productCode: "premium_annual", contact: f.contact, amountMinor: 1,
    }));
    await assert.rejects(() => createAnnualCheckout(f.service, f.workspace, {
      provider: "paytoday", productCode: "fmd_kit", contact: f.contact,
    }));
    const cancelled = await fetch(base + "/api/billing/subscription/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    assert.equal(cancelled.status, 200); assert.equal((await cancelled.json()).cancelAtPeriodEnd, true);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("monthly grace expiry enforces read/write visibility on other devices and verified renewal restores preserved records", async () => {
  const { fixtureConfig } = await import("./helpers/paytoday-fixture");
  const config = fixtureConfig(); config.offer = { ...config.offer, product: "breedlog_premium_monthly" };
  const f = fixture(storage.paymentTransaction, config);
  const paid = new Date(); paid.setUTCMonth(paid.getUTCMonth() - 1); paid.setUTCDate(paid.getUTCDate() - 4);
  f.setNow(paid.toISOString()); const first = await f.create(); await f.service.reconcile(f.workspace, first.orderId);
  const ids: number[] = [];
  for (let i = 0; i < 35; i++) ids.push((await storage.createAnimal(f.workspace, { tagId: `HTTP-GRACE-${i}`, sex: "ewe", status: i === 34 ? "culled" : "active" } as any)).id);
  const app = express(); app.use(express.json()); const server = createServer(app); await registerRoutes(server, app);
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const headers = { "Content-Type": "application/json", "x-test-user-id": f.workspace, "x-test-device-id": "another-farm-device" };
  try {
    const listed = await (await fetch(base + "/api/animals", { headers })).json(); assert.equal(listed.length, 31);
    assert.equal((await fetch(base + `/api/animals/${ids[33]}`, { headers })).status, 404);
    assert.equal((await fetch(base + `/api/animals/${ids[33]}`, { method: "PUT", headers, body: JSON.stringify({ name: "bypass" }) })).status, 404);
    assert.equal((await storage.getAnimals(f.workspace, {})).length, 35);
    assert.equal((await fetch(base + "/api/billing/checkout-session", { method: "POST", headers,
      body: JSON.stringify({ provider: "paytoday", productCode: "premium_monthly", currency: "USD", contact: f.contact }) })).status, 503);
    const usd = await (await fetch(base + "/api/billing/catalog?billingCountry=US", { headers })).json();
    assert.equal(usd.pricing.currency, "USD"); assert.equal(usd.pricing.monthlyMinor, null); assert.deepEqual(usd.products, []);
    const zar = await (await fetch(base + "/api/billing/catalog?billingCountry=US&currency=ZAR", { headers })).json();
    assert.equal(zar.pricing.currency, "ZAR"); assert.equal(zar.products[0].amountMinor, 7999);
    f.setNow(new Date().toISOString()); const next = await f.create(); await f.service.reconcile(f.workspace, next.orderId);
    const restored = await (await fetch(base + "/api/animals", { headers })).json(); assert.equal(restored.length, 35);
    assert.equal((await fetch(base + `/api/animals/${ids[33]}`, { headers })).status, 200);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});
