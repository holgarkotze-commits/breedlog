import { createAnnualCheckout } from "../server/paytoday-routes";
import { PaymentRejected, PaymentUnavailable } from "../server/paytoday-types";
import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryStorage } from "../server/storage";
import { AnnualPayToday, assertAnnualConfig, runtimeAnnualConfig } from "../server/paytoday-annual";
import { fixture, fixtureConfig, fixtureContract, annualConformance } from "./helpers/paytoday-fixture";
import { installedPayTodayContract, PayTodayAdapter } from "../server/paytoday-adapter";
import { applyBillingEvent, getEntitlementState, getBillingSubscriptionState, cancelBillingSubscription,
  createCheckoutSession, completeTestCheckoutSession } from "../server/commercial";
import { BREEDLOG_PLANS, premiumPrice } from "../shared/commercial";
import { verifyBillingEventReplay } from "./helpers/billing-event-replay";

test("simulator event keys are bounded and replays preserve payment state", () =>
  verifyBillingEventReplay(new InMemoryStorage()));

for (const outcome of ["success", "timeout", "malformed", "non-2xx"] as const) {
  test(`lookup diagnostics omit secret URLs on ${outcome}`, async () => {
    const token = "synthetic-private-lookup-token";
    const logs: unknown[][] = [];
    const original = { log: console.log, warn: console.warn, error: console.error };
    const contract = { ...fixtureContract, async verifyJwt(_token: string, purpose: string) {
      if (purpose === "configuration") return { data: { status: "success", authorization: { access_token: "synthetic-access" } } };
      return { intent: { transaction_status: "pending", invoice_number: "BREEDLOG-FIXTURE", amount: 123,
        payment_token: "synthetic-intent-id" }, fixtureMerchant: "synthetic-merchant", fixtureCurrency: "NAD" };
    } };
    const network: typeof fetch = async input => {
      const url = String(input);
      if (url.includes("/lookup/")) {
        assert.ok(url.includes(token)); // observed transport, not a live contract
        if (outcome === "timeout") throw new Error("timeout at " + url);
        if (outcome === "malformed") return new Response("broken-json");
        if (outcome === "non-2xx") return new Response(url, { status: 503 });
      }
      return new Response(JSON.stringify({ token: "synthetic-verified-envelope" }));
    };
    try {
      console.log = console.warn = console.error = (...args) => { logs.push(args); };
      const adapter = new PayTodayAdapter("sandbox", { handle: "synthetic-merchant", key: "synthetic-key" }, contract, network);
      if (outcome === "success") assert.equal((await adapter.lookup(token)).status, "pending");
      else await assert.rejects(() => adapter.lookup(token), err => {
        assert.ok(err instanceof Error);
        assert.ok(!JSON.stringify({ message: err.message, stack: err.stack, ...err }).includes(token));
        assert.equal(err.cause, undefined);
        return true;
      });
      assert.deepEqual(logs, []);
    } finally { Object.assign(console, original); }
  });
}

test("annual candidate memory transaction conformance", async t => {
  const storage = new InMemoryStorage();
  await annualConformance(t, storage.paymentTransaction);
});

test("gates default off, no verified contract installed, flags alone cannot enable", () => {
  assert.equal(runtimeAnnualConfig(), undefined);
  const old = process.env.BREEDLOG_PAYTODAY_ENABLED;
  try {
    process.env.BREEDLOG_PAYTODAY_ENABLED = "1";
    assert.equal(installedPayTodayContract(), undefined);
    assert.equal(runtimeAnnualConfig(), undefined);
  } finally {
    if (old === undefined) delete process.env.BREEDLOG_PAYTODAY_ENABLED;
    else process.env.BREEDLOG_PAYTODAY_ENABLED = old;
  }
  assert.throws(() => assertAnnualConfig(undefined));
  for (const key of ["merchantAuthorizationRef", "priceApprovalRef", "contractEvidenceRef"] as const) {
    const config = fixtureConfig(); config[key] = "";
    assert.throws(() => assertAnnualConfig(config));
  }
  for (const patch of [{ currency: "USD" }, { amountMinor: 0 }, { amountMinor: 12.5 },
    { product: "fmd" }, { provider: "other" }, { version: "" }, { merchant: "" }, { contractVersion: "" }]) {
    const config = fixtureConfig(); Object.assign(config.offer, patch);
    assert.throws(() => assertAnnualConfig(config));
  }
  const config = fixtureConfig(); config.enabled = false;
  assert.throws(() => new AnnualPayToday(config, new InMemoryStorage().paymentTransaction, {} as any));
  assert.equal(BREEDLOG_PLANS.premium.priceNadYearly, 799, "approved annual pricing");
});

test("expired annual entitlement downgrades without deleting livestock or extending access", async () => {
  const storage = new InMemoryStorage(), f = fixture(storage.paymentTransaction);
  await storage.createAnimal(f.workspace, { tagId: "fixture-herd-preserved", sex: "ewe", status: "active" } as any);
  const existingHerd = await storage.getAnimals(f.workspace, {});
  const o = await f.create();
  await f.service.reconcile(f.workspace, o.orderId);
  const key = "commercial:entitlement:" + f.workspace;
  const ent = JSON.parse((await storage.getSystemSetting(key))!);
  await storage.setSystemSetting(key, JSON.stringify({ ...ent, paidUntil: "2000-01-01T00:00:00Z" }));
  assert.equal((await getEntitlementState(storage, f.workspace)).planId, "free");
  assert.deepEqual(await storage.getAnimals(f.workspace, {}), existingHerd);
  const sk = "commercial:subscription:" + f.workspace;
  const sub = JSON.parse((await storage.getSystemSetting(sk))!);
  await storage.setSystemSetting(sk, JSON.stringify({ ...sub, currentPeriodEnd: "2000-01-01T00:00:00Z" }));
  assert.equal((await getBillingSubscriptionState(storage, f.workspace))!.status, "expired");
  await assert.rejects(() => cancelBillingSubscription(storage, f.workspace));
  await assert.rejects(() => applyBillingEvent(storage, {
    accountId: f.workspace, provider: "test-provider", providerEventId: "fake-regrant",
    eventType: "subscription.created", planId: "premium",
  }));
  await assert.rejects(() => applyBillingEvent(storage, {
    accountId: "another", provider: "paytoday", providerEventId: "fake-provider",
    eventType: "subscription.created", planId: "premium",
  }));
  const checkout = await createCheckoutSession(storage, f.workspace, "premium_annual");
  await assert.rejects(() => completeTestCheckoutSession(storage, checkout.sessionId));
  assert.equal((await getBillingSubscriptionState(storage, f.workspace))!.provider, "paytoday");
});

// Exercise the public checkout boundary with a synthetic contract only.
for (const [interval, amountMinor, wire] of [["monthly", 7999, 79.99], ["annual", 79900, 799]] as const) {
  test(`NAD ${interval} survives create, exact invoice lookup and concurrent replay`, async () => {
    assert.equal(premiumPrice("NAD", interval), amountMinor);
    const tx = new InMemoryStorage().paymentTransaction;
    const config = fixtureConfig();
    config.offer = { ...config.offer, product: `breedlog_premium_${interval}`, amountMinor };
    const f = fixture(tx, config);
    const order = await createAnnualCheckout(f.service, f.workspace, {
      productCode: `premium_${interval}`, provider: "paytoday", currency: "NAD", contact: f.contact,
    });
    const request = JSON.parse(f.calls[1].init!.body as string);
    assert.equal(request.amount, wire);
    assert.equal(request.invoice_number, order.orderId);
    const results = await Promise.all([f.service, f.restart()].map(s => s.reconcile(f.workspace, order.orderId)));
    assert.deepEqual(results[0], results[1]);
    assert.equal(results[0].status, "paid");
    assert.equal(f.calls.filter(c => c.url.endsWith("/create/payment/intent/")).length, 1);
    assert.equal((await tx(f.workspace, t => t.getOrder(order.orderId)))?.offer.amountMinor, amountMinor);
  });
}

test("an incompatible price mapping cannot reserve an invoice or contact the provider", async () => {
  const tx = new InMemoryStorage().paymentTransaction;
  const config = fixtureConfig();
  config.offer = { ...config.offer, product: "breedlog_premium_monthly", amountMinor: 7999 };
  const f = fixture(tx, config);
  let requests = 0;
  for (const amountToProvider of [
    () => 79, () => 80, () => NaN, () => Infinity, () => " ", () => { throw Error("private mapping diagnostic"); },
  ]) {
    const adapter = new PayTodayAdapter("sandbox", { handle: config.offer.merchant, key: "fixture" },
      { ...fixtureContract, amountToProvider }, async () => { requests++; throw Error("unexpected network"); });
    const service = new AnnualPayToday(config, tx, adapter);
    await assert.rejects(() => createAnnualCheckout(service, f.workspace, {
      productCode: "premium_monthly", provider: "paytoday", currency: "NAD", contact: f.contact,
    }), PaymentUnavailable);
    assert.equal(requests, 0);
    assert.equal(await tx(f.workspace, t => t.hasPaymentOrder()), false);
  }
});

test("unapproved or malformed invoice references never reach the shared merchant", async () => {
  const f = fixture(new InMemoryStorage().paymentTransaction);
  for (const id of ["BREEDLOG-", "BREEDLOG-" + "A".repeat(31), "BREEDLOG-" + "F".repeat(33),
    "STITCHWORX-VIDEON-0123456789AB", "STITCHWORX-BREEDLOG-0123456789AB"]) {
    await assert.rejects(() => f.provider.create(id, f.config.offer, f.contact, f.config.returnOrigin), PaymentRejected);
  }
  assert.equal(f.calls.length, 0);
});
