import assert from "node:assert/strict";
import { SignJWT } from "jose";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { runtimePayments } from "../../server/paytoday-runtime";
import { PaymentRejected, PaymentUnavailable, type PaymentTransact } from "../../server/paytoday-types";
// Ephemeral, strictly local credentials. Exercise the same verification path
// as production, including in the SQL and browser suites.
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const fixtureProfile = {
  issuer: "https://issuer.invalid", audience: "synthetic-breedlog",
  version: "test-rsa-v1", algorithm: "RS256", evidenceRef: "SYNTHETIC-ONLY",
  publicKey: pair.publicKey.export({ format: "pem", type: "spki" }).toString(),
  merchantPath: ["fixtureMerchant"], currencyPath: ["fixtureCurrency"],
};
export function signedResponse(claims: Record<string, any>, headers = {}) {
  return new SignJWT({ iss: fixtureProfile.issuer, aud: fixtureProfile.audience,
    exp: Math.floor(Date.now() / 1000) + 120, ...claims })
    .setProtectedHeader({ alg: "RS256", ...headers }).sign(pair.privateKey);
}

// No network, keys, JWT mapping, hosted URL or hours from a real shop.
export const sharedSettings = {
  NODE_ENV: "production", BREEDLOG_PAYTODAY_ENABLED: "1",
  DATABASE_URL: "postgres://fixture.invalid/example",
  PAYTODAY_HANDLE: "fixture-shared", PAYTODAY_KEY: "fixture-secret",
  PAYTODAY_PAYMENT_ORIGIN: "https://fixture.today.com.na",
  BREEDLOG_PAYTODAY_INTENT_KEY: "a7".repeat(32),
};
export const linkedShop = {
  BREEDLOG_PAYTODAY_SHOP: "fmd", PAYTODAY_ENVIRONMENT: "production",
  PAYTODAY_HANDLE: undefined, PAYTODAY_KEY: undefined,
  PAYTODAY_SHOP_HANDLE: sharedSettings.PAYTODAY_HANDLE,
  PAYTODAY_SHOP_KEY: sharedSettings.PAYTODAY_KEY,
};
const cutover = {
  PAYTODAY_PREVIOUS_HANDLE: sharedSettings.PAYTODAY_HANDLE,
  PAYTODAY_PREVIOUS_KEY: sharedSettings.PAYTODAY_KEY,
  PAYTODAY_PREVIOUS_PAYMENT_ORIGIN: sharedSettings.PAYTODAY_PAYMENT_ORIGIN,
  PAYTODAY_HANDLE: "fixture-dedicated", PAYTODAY_KEY: "fixture-new-secret",
};
export const buyer = { firstName: "Local", lastName: "Test", email: "farmer@example.invalid", phone: "000" };
export const selection = { productCode: "premium_annual", currency: "NAD" };

export function sharedShop(tx: PaymentTransact, restart = tx, pendingFirst = false) {
  const now = new Date("2030-01-02T00:00:00Z");
  const creates: any[] = [], lookups: string[] = [];
  const intents = new Map<string, any>();
  const firstLookup = new Set<string>();
  let forge = false;
  const network: typeof fetch = async (url, init) => {
    assert.equal(init!.redirect, "error");
    const path = new URL(String(url));
    assert.equal(path.origin, "https://admin.today.com.na");
    const body = init?.body && JSON.parse(String(init.body));
    const bearer = new Headers(init?.headers).get("authorization");
    let claims: any;
    if (path.pathname === "/web/configuration/intent/") {
      assert.equal(body.key, body.handle === "fixture-shared" ? "fixture-secret" : "fixture-new-secret");
      claims = { data: { status: "success", authorization: { access_token: "auth-" + body.handle } } };
    } else if (path.pathname === "/web/create/payment/intent/") {
      assert.equal(bearer, "Bearer auth-" + body.handle);
      assert.match(body.invoice_number, /^STITCHWORX-BREEDLOG-[A-F0-9]{12}$/);
      assert.equal(body.amount, 799);
      const token = "private-" + randomUUID();
      creates.push(body);
      intents.set(token, { fixtureCurrency: "NAD", fixtureMerchant: body.handle, data: { intent: {
        invoice_number: body.invoice_number, payment_token: token, amount: "799.00",
        transaction_status: "success", transaction_data: { status: "success",
          payment_reference: randomUUID(), time_stamp: now.toISOString() },
      } } });
      claims = { data: { payment_url: sharedSettings.PAYTODAY_PAYMENT_ORIGIN + "/checkout/" + randomUUID(),
        payment_intent_token: token } };
    } else {
      assert.equal(init?.method, "GET");
      const token = /^\/web\/payment\/lookup\/([^/]+)\/$/.exec(path.pathname)?.[1];
      assert.ok(token);
      claims = intents.get(token);
      assert.ok(claims);
      lookups.push(bearer!);
      assert.equal(bearer, "Bearer auth-" + creates[[...intents.keys()].indexOf(token)].handle);
      if (forge) return Response.json({ token: "tampered.reply" });
      if (pendingFirst && !firstLookup.has(token)) {
        firstLookup.add(token);
        claims = structuredClone(claims);
        claims.data.intent.transaction_status = "pending";
        delete claims.data.intent.transaction_data;
      }
    }
    return Response.json({ token: await signedResponse(claims) });
  };
  function connect(settings = {}, transact = tx) {
    const service = runtimePayments(transact, {
      ...sharedSettings, BREEDLOG_PAYTODAY_VERIFICATION: JSON.stringify(fixtureProfile), ...settings,
    }, undefined, network, () => now);
    assert.ok(service);
    return service;
  }
  return { service: connect(), switchShop: () => connect(cutover, restart), connect, creates, intents, lookups,
    forge(value: boolean) { forge = value; } };
}

export async function sharedAccountChecks(
  t: { test: (name: string, fn: () => Promise<void>) => Promise<unknown> },
  tx: PaymentTransact, restart: PaymentTransact = tx,
) {
  const snapshot = (workspace: string, id: string) => tx(workspace, async s => ({
    order: await s.getOrder(id), sub: await s.getSetting("commercial:subscription:" + workspace),
    access: await s.getSetting("commercial:entitlement:" + workspace),
  }));
  await t.test("shared shop rejects monthly rounding, unknown currencies, simulated or cross-product invoices", async () => {
    const f = sharedShop(tx, restart), w = randomUUID();
    for (const selection of [{ productCode: "premium_monthly", currency: "NAD" },
      { productCode: "premium_annual", currency: "ZAR" }, { productCode: "premium_annual" },
      { productCode: "videon", currency: "NAD" }]) {
      await assert.rejects(f.service.create(w, buyer, selection), PaymentRejected);
    }
    assert.equal(f.creates.length, 0);
    assert.equal(await tx(w, s => s.hasPaymentOrder()), false);
    const { orderId } = await f.service.create(w, buyer, selection);
    assert.equal(f.creates[0].return_url, "https://breedlog.stitchworx.net/api/billing/paytoday/return?order=" + orderId);
    const before = await snapshot(w, orderId);
    assert.equal(before.order?.providerInvoice, f.creates[0].invoice_number);
    const [token, original] = [...f.intents][0];
    assert.ok(!JSON.stringify(before).includes(token));
    f.forge(true);
    await assert.rejects(f.service.reconcile(w, orderId), PaymentRejected);
    f.forge(false);
    for (const corrupt of [
      (p: any) => { p.data.intent.invoice_number = "STITCHWORX-VIDEON-ABCDEF123456"; },
      (p: any) => { p.data.intent.invoice_number = "FMD-123456ABCDEF"; },
      (p: any) => { p.data.intent.invoice_number = "STITCHWORX-BREEDLOG-ABCDEF123456"; },
      (p: any) => { p.data.intent.payment_token = "other"; },
      (p: any) => { p.data.intent.transaction_status = "unknown"; },
      (p: any) => { p.success = false; },
      (p: any) => { p.data.intent.amount = "799.01"; },
      (p: any) => { p.data.intent.transaction_data.currency = "ZAR"; },
      (p: any) => { p.data.intent.transaction_data.amount = 798; },
      (p: any) => { delete p.fixtureMerchant; },
      (p: any) => { delete p.fixtureCurrency; },
      (p: any) => { p.fixtureMerchant = "fixture-dedicated"; },
      (p: any) => { p.data.intent.transaction_data.status = "pending"; },
      (p: any) => { delete p.data.intent.transaction_data.payment_reference; },
      (p: any) => { p.data.intent.transaction_data.time_stamp = "2030-01-02"; },
    ]) {
      const copy = structuredClone(original);
      corrupt(copy);
      f.intents.set(token, copy);
      await assert.rejects(f.service.reconcile(w, orderId), PaymentRejected);
      assert.deepEqual(await snapshot(w, orderId), before);
    }
  });

  await t.test("after cutover the original shop alone settles and refunds its invoice, including during a sales pause", async () => {
    const f = sharedShop(tx, restart), w = randomUUID(), other = randomUUID();
    const a = await f.service.create(w, buyer, selection);
    const after = f.switchShop();
    assert.equal(await after.pending(w), a.orderId);
    assert.equal(await after.pending(other), undefined);
    await assert.rejects(after.create(w, buyer, selection), PaymentRejected);
    await assert.rejects(after.reconcile(other, a.orderId), PaymentRejected);
    await assert.rejects(f.connect({ PAYTODAY_HANDLE: "fixture-dedicated", PAYTODAY_KEY: "fixture-new-secret" })
      .reconcile(w, a.orderId), PaymentUnavailable);
    assert.equal(f.lookups.length, 0);
    const b = await after.create(other, buyer, selection);
    assert.deepEqual(f.creates.map(b => b.handle), ["fixture-shared", "fixture-dedicated"]);
    const paused = f.connect({ ...cutover, BREEDLOG_PAYTODAY_ENABLED: "reconcile" }, restart);
    await assert.rejects(paused.create(randomUUID(), buyer, selection), PaymentUnavailable);
    const result = await Promise.all([after.reconcile(w, a.orderId), paused.reconcile(w, a.orderId)]);
    assert.deepEqual(result.map(r => r.status), ["paid", "paid"]);
    assert.deepEqual(f.lookups, ["Bearer auth-fixture-shared", "Bearer auth-fixture-shared"]);
    assert.equal(await after.pending(w), undefined);
    const first = await snapshot(w, a.orderId);
    assert.equal(JSON.parse(first.access!).paidUntil, "2031-01-02T00:00:00.000Z");
    const [oldIntent, newIntent] = [...f.intents.values()].map(p => p.data.intent);
    const savedReference = newIntent.transaction_data.payment_reference;
    newIntent.transaction_data.payment_reference = oldIntent.transaction_data.payment_reference;
    await assert.rejects(after.reconcile(other, b.orderId), PaymentRejected);
    newIntent.transaction_data.payment_reference = savedReference;
    assert.equal((await after.reconcile(other, b.orderId)).status, "paid");
    const second = await snapshot(other, b.orderId);
    oldIntent.transaction_status = "refunded";
    assert.equal((await paused.reconcile(w, a.orderId)).status, "revoked");
    assert.equal(JSON.parse((await snapshot(w, a.orderId)).access!).planId, "free");
    assert.deepEqual(await snapshot(other, b.orderId), second);
    oldIntent.transaction_status = "success";
    assert.equal((await after.reconcile(w, a.orderId)).status, "revoked");
    assert.equal(f.creates.length, 2);
  });
  await t.test("linked FMD settings survive a dedicated shop cutover without copying the original secrets", async () => {
    const f = sharedShop(tx, restart), first = randomUUID(), second = randomUUID();
    const interim = f.connect(linkedShop);
    const order = await interim.create(first, buyer, selection);
    const next = f.connect({ ...linkedShop, ...cutover, BREEDLOG_PAYTODAY_SHOP: "fmd-previous",
      PAYTODAY_PREVIOUS_HANDLE: undefined, PAYTODAY_PREVIOUS_KEY: undefined }, restart);
    const fresh = await next.create(second, buyer, selection);
    assert.deepEqual(f.creates.map(body => body.handle), ["fixture-shared", "fixture-dedicated"]);
    assert.equal((await next.reconcile(first, order.orderId)).status, "paid");
    assert.equal((await next.reconcile(second, fresh.orderId)).status, "paid");
    [...f.intents.values()][0].data.intent.transaction_status = "refunded";
    assert.equal((await next.reconcile(first, order.orderId)).status, "revoked");
    assert.deepEqual(f.lookups, ["Bearer auth-fixture-shared", "Bearer auth-fixture-dedicated", "Bearer auth-fixture-shared"]);
  });

  await t.test("a duplicate provider invoice cannot reserve a second workspace", async () => {
    const w = randomUUID(), other = randomUUID(), f = sharedShop(tx, restart);
    const order = await f.service.create(w, buyer, selection);
    const saved = (await snapshot(w, order.orderId)).order!;
    const id = "BREEDLOG-" + randomUUID().replaceAll("-", "").toUpperCase();
    await assert.rejects(restart(other, s => s.insertOrder({ ...saved, workspace: other, id })));
    assert.equal(await tx(other, s => s.hasPaymentOrder()), false);
  });
}
