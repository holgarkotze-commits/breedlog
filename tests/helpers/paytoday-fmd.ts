import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { jwtVerify } from "jose";
import { runtimePayments } from "../../server/paytoday-runtime";
import { PaymentRejected, PaymentUnavailable, type PaymentTransact } from "../../server/paytoday-types";
import { buyer, fixtureProfile, selection, sharedSettings, signedResponse } from "./paytoday-shared";

const keys = generateKeyPairSync("ed25519");
const options = {
  ...sharedSettings, PAYTODAY_KEY: undefined, BREEDLOG_PAYTODAY_SHOP: "fmd-relay",
  BREEDLOG_FMD_SIGNING_KEY: keys.privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
  BREEDLOG_PAYTODAY_VERIFICATION: JSON.stringify(fixtureProfile),
};

export async function relayChecks(
  t: { test: (name: string, fn: () => Promise<void>) => Promise<unknown> },
  tx: PaymentTransact, other: PaymentTransact = tx,
) {
  const time = new Date();
  const now = () => time;
  const audience = "https://fmddefensekit.com/api/breedlog/annual";
  const connect = (network: typeof fetch, env = {}, store = tx) =>
    runtimePayments(store, { ...options, ...env }, undefined, network, now)!;
  const offline = async () => { throw new Error("offline"); };
  await t.test("FMD needs a separate signing identity and trusted replies, no shop secret or silent fallback", async () => {
    for (const patch of [
      { BREEDLOG_FMD_SIGNING_KEY: undefined }, { BREEDLOG_FMD_SIGNING_KEY: "invalid" },
      { PAYTODAY_KEY: "wrong" }, { PAYTODAY_SHOP_HANDLE: "other" }, { PAYTODAY_SHOP_KEY: "other" },
      { PAYTODAY_PRIVATE_KEY: "wrong" }, { PAYTODAY_HANDLE: "" }, { BREEDLOG_PAYTODAY_ENABLED: undefined },
      { PAYTODAY_ENVIRONMENT: "sandbox" }, { BREEDLOG_PAYTODAY_VERIFICATION: undefined },
      { BREEDLOG_PAYTODAY_INTENT_KEY: undefined }, { PAYTODAY_PAYMENT_ORIGIN: undefined },
      { BREEDLOG_PAYTODAY_SHOP: undefined }, { BREEDLOG_PAYTODAY_SHOP: "fmd-relay-previous" },
    ]) assert.equal(connect(offline, patch), undefined);
    const w = randomUUID(), service = connect(offline);
    assert.equal(await service.available(), false);
    await assert.rejects(service.create(w, buyer, selection), PaymentUnavailable);
    assert.equal(await tx(w, s => s.hasPaymentOrder()), false);
  });
  await t.test("only one FMD worker can dispatch, settlement and refunds stay pinned to the original shop", async () => {
    const w = randomUUID(), token = "intent-" + randomUUID(), reference = randomUUID();
    let createCount = 0, claimCount = 0, invoice = "", status = "success", proof: any;
    let tamper = true;
    const network: typeof fetch = async (url, init) => {
      assert.equal(url, audience);
      assert.equal(init?.redirect, "error");
      assert.equal(init?.method, "POST");
      const body = JSON.parse(String(init!.body));
      const { payload: p } = await jwtVerify(body.request, keys.publicKey, {
        issuer: "https://breedlog.stitchworx.net", audience, currentDate: time,
        algorithms: ["EdDSA"], typ: "breedlog-fmd+jwt",
      });
      assert.equal(p.merchant, options.PAYTODAY_HANDLE);
      assert.equal(p.exp! - p.iat!, 45);
      if (p.operation === "ready") return new Response(null, { status: 204 });
      if (p.operation === "create") {
        assert.deepEqual(p.contact, buyer);
        assert.equal(p.amount, 799);
        assert.equal(p.currency, "NAD");
        assert.equal(p.workspace, w);
        invoice = String(p.invoice);
        assert.match(invoice, /^STITCHWORX-BREEDLOG-[0-9A-F]{12}$/);
        proof = body;
        await assert.rejects(first.claimFmdCreate!({ request: "forged" }));
        const attempts = await Promise.allSettled([first.claimFmdCreate!(body), second.claimFmdCreate!(body)]);
        claimCount += attempts.filter(a => a.status === "fulfilled").length;
        createCount++;
        return Response.json({ token: await signedResponse({ data: {
          payment_url: options.PAYTODAY_PAYMENT_ORIGIN + "/checkout/example", payment_intent_token: token,
        } }) });
      }
      assert.equal(p.operation, "lookup");
      assert.equal(p.invoice, invoice);
      assert.equal(p.intent, token);
      if (tamper) return Response.json({ token: "invalid.provider.reply" });
      return Response.json({ token: await signedResponse({
        fixtureCurrency: "NAD", fixtureMerchant: options.PAYTODAY_HANDLE,
        data: { intent: { payment_token: token, invoice_number: invoice, amount: "799.00",
          transaction_status: status, transaction_data: { status: "success", payment_reference: reference,
            time_stamp: time.toISOString() } } },
      }) });
    };
    const first = connect(network), second = connect(network, {}, other);
    assert.equal(first.fmdCheckout, true);
    assert.equal(await first.available(), true);
    const order = await first.create(w, buyer, selection);
    assert.equal(order.status, "pending");
    assert.equal(claimCount, 1);
    assert.ok(!JSON.stringify(order).includes(token));
    await assert.rejects(second.claimFmdCreate!(proof));
    await assert.rejects(second.create(w, buyer, selection), PaymentRejected);
    const snapshot = () => tx(w, async s => [await s.getOrder(order.orderId),
      await s.getSetting("commercial:entitlement:" + w), await s.getSetting("commercial:subscription:" + w)]);
    const before = await snapshot();
    assert.ok(!JSON.stringify(before).includes(token));
    await assert.rejects(first.reconcile(w, order.orderId), PaymentRejected);
    assert.deepEqual(await snapshot(), before);
    tamper = false;
    const paused = connect(network, { BREEDLOG_PAYTODAY_ENABLED: "reconcile" }, other);
    assert.equal(paused.claimFmdCreate, undefined);
    assert.equal(await paused.available(), false);
    assert.equal((await paused.reconcile(w, order.orderId)).status, "paid");
    const moved = connect(network, { BREEDLOG_PAYTODAY_SHOP: "fmd-relay-previous",
      PAYTODAY_PREVIOUS_HANDLE: options.PAYTODAY_HANDLE, PAYTODAY_PREVIOUS_PAYMENT_ORIGIN: options.PAYTODAY_PAYMENT_ORIGIN,
      PAYTODAY_HANDLE: "new-shop", PAYTODAY_KEY: "new-fixture" });
    assert.equal(moved.fmdCheckout, false);
    assert.equal(moved.claimFmdCreate, undefined);
    status = "refunded";
    assert.equal((await moved.reconcile(w, order.orderId)).status, "revoked");
    status = "success";
    assert.equal((await second.reconcile(w, order.orderId)).status, "revoked");
    assert.equal(createCount, 1);
  });
  await t.test("signed response without a consumed FMD reservation cannot start checkout", async () => {
    const w = randomUUID();
    let calls = 0;
    const service = connect(async () => ++calls === 1 ? new Response(null, { status: 204 }) :
      Response.json({ token: await signedResponse({ data: { payment_url: options.PAYTODAY_PAYMENT_ORIGIN + "/x",
        payment_intent_token: "fabricated" } }) }));
    await assert.rejects(service.create(w, buyer, selection), PaymentRejected);
    const id = await service.pending(w);
    assert.ok(id);
    assert.equal((await service.reconcile(w, id)).status, "recovery_required");
    assert.equal(calls, 2);
  });
}
