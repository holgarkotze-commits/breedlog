import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryStorage } from "../server/storage";
import { AnnualPayToday, assertAnnualConfig, runtimeAnnualConfig } from "../server/paytoday-annual";
import { fixture, fixtureConfig, fixtureContract, annualConformance } from "./helpers/paytoday-fixture";
import { installedPayTodayContract, PayTodayAdapter } from "../server/paytoday-adapter";
import { applyBillingEvent, getEntitlementState, getBillingSubscriptionState, cancelBillingSubscription,
  createCheckoutSession, completeTestCheckoutSession } from "../server/commercial";
import { BREEDLOG_PLANS } from "../shared/commercial";
import { responseVerification } from "../server/paytoday-verification";
import { PaymentRejected } from "../server/paytoday-types";
import { PAYTODAY_HOSTS } from "../server/paytoday-adapter";
import { sharedAccountChecks, sharedSettings, linkedShop, fixtureProfile, signedResponse } from "./helpers/paytoday-shared";
import { runtimePayments } from "../server/paytoday-runtime";
import { relayChecks } from "./helpers/paytoday-fmd";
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

test("shared shop needs a verifier, explicit settings, a payment host and persistent storage", () => {
  const tx = new InMemoryStorage().paymentTransaction;
  const network = async () => { throw new Error("No network during configuration"); };
  assert.equal(runtimePayments(tx, sharedSettings, undefined, network), undefined);
  const contract = installedPayTodayContract(fixtureContract, sharedSettings.PAYTODAY_PAYMENT_ORIGIN)!;
  assert.throws(() => contract.amountToProvider(7999));
  for (const bad of ["https://today.com.na.attacker.invalid", "http://pay.today.com.na", "https://user@pay.today.com.na",
    "https://pay.today.com.na/path", "https://pay.today.com.na:444", "https://pay.today.com.na?q=1"]) {
    assert.equal(installedPayTodayContract(fixtureContract, bad), undefined);
  }
  for (const patch of [{ NODE_ENV: "test" }, { USE_IN_MEMORY_STORAGE: "1" }, { DATABASE_URL: "" },
    { PAYTODAY_HANDLE: " " }, { PAYTODAY_KEY: "" }, { BREEDLOG_PAYTODAY_INTENT_KEY: "short" },
    { BREEDLOG_PAYTODAY_ENABLED: "0" }, { PAYTODAY_PREVIOUS_HANDLE: "unpaired" },
    { PAYTODAY_PAYMENT_ORIGIN: "" }]) {
    assert.equal(runtimePayments(tx, { ...sharedSettings, ...patch }, fixtureContract, network), undefined);
  }
});

test("linked settings cannot silently activate, mix shops or override the provider environment", () => {
  const tx = new InMemoryStorage().paymentTransaction;
  const network = async () => { throw Error("No network during configuration"); };
  const env = { ...sharedSettings, ...linkedShop, BREEDLOG_PAYTODAY_VERIFICATION: JSON.stringify(fixtureProfile) };
  assert.ok(runtimePayments(tx, env, undefined, network));
  for (const patch of [
    { BREEDLOG_PAYTODAY_SHOP: undefined }, { BREEDLOG_PAYTODAY_SHOP: "unknown" },
    { PAYTODAY_ENVIRONMENT: "sandbox" }, { PAYTODAY_HANDLE: "other" }, { PAYTODAY_KEY: "other" },
    { PAYTODAY_SHOP_HANDLE: undefined }, { PAYTODAY_SHOP_KEY: undefined, PAYTODAY_PRIVATE_KEY: "unused" },
    { BREEDLOG_PAYTODAY_ENABLED: undefined }, { BREEDLOG_PAYTODAY_VERIFICATION: undefined },
    { BREEDLOG_PAYTODAY_SHOP: "fmd-previous", PAYTODAY_KEY: "new-key", PAYTODAY_HANDLE: "new-shop" },
    { BREEDLOG_PAYTODAY_SHOP: "fmd-previous", PAYTODAY_KEY: "new-key", PAYTODAY_HANDLE: "new-shop",
      PAYTODAY_PREVIOUS_PAYMENT_ORIGIN: env.PAYTODAY_PAYMENT_ORIGIN, PAYTODAY_PREVIOUS_KEY: "ambiguous" },
  ]) {
    assert.equal(runtimePayments(tx, { ...env, ...patch }, undefined, network), undefined);
  }
});

test("response trust profile requires a pinned public key and verified claims", async () => {
  const profile = (patch = {}) => responseVerification({ NODE_ENV: "production",
    BREEDLOG_PAYTODAY_VERIFICATION: JSON.stringify({ ...fixtureProfile, ...patch }) });
  for (const patch of [{ algorithm: "none" }, { algorithm: "HS256" }, { algorithm: "ES256" },
    { publicKey: sharedSettings.PAYTODAY_KEY }, { evidenceRef: "" }, { issuer: "" }, { audience: "" },
    { merchantPath: ["__proto__"] }, { currencyPath: ["constructor"] }, { currencyPath: ["fixtureMerchant"] }]) {
    assert.equal(profile(patch), undefined);
  }
  const verifier = profile()!;
  const payload = { data: { intent: {} }, fixtureMerchant: "local", fixtureCurrency: "NAD" };
  const valid = await signedResponse(payload);
  const verify = (token: string) => verifier.verifyJwt(token, "lookup", PAYTODAY_HOSTS.production);
  assert.deepEqual(verifier.context(await verify(valid)), { merchant: "local", currency: "NAD" });
  assert.equal(verifier.context(Object.create(payload)), undefined);
  await assert.rejects(verifier.verifyJwt(valid, "lookup", PAYTODAY_HOSTS.sandbox), PaymentRejected);
  await assert.rejects(verifier.verifyJwt(valid, "create", PAYTODAY_HOSTS.production), PaymentRejected);
  const [head, body, signature] = valid.split(".");
  await assert.rejects(verify([head, body, (signature[0] === "A" ? "B" : "A") + signature.slice(1)].join(".")), PaymentRejected);
  await assert.rejects(verify(await signedResponse(payload, { jku: "https://untrusted.invalid" })), PaymentRejected);
  for (const patch of [{ exp: 0 }, { exp: undefined }, { nbf: Math.floor(Date.now() / 1000) + 3600 },
    { iss: "wrong" }, { aud: "wrong" }, { data: { intent: {}, payment_url: "ambiguous" } }]) {
    await assert.rejects(verify(await signedResponse({ ...payload, ...patch })), PaymentRejected);
  }
});

test("shared shop and merchant cutover in memory", t =>
  sharedAccountChecks(t, new InMemoryStorage().paymentTransaction));

test("FMD relay in memory", t => relayChecks(t, new InMemoryStorage().paymentTransaction));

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
