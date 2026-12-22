import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { IStorage } from "../../server/storage";
import { applyBillingEvent, cancelBillingSubscription, completeTestCheckoutSession,
  createCheckoutSession, purgeCommercialState, simulateBillingProviderEvent } from "../../server/commercial";

// Run against both stores. Oversized keys used to work only in memory.
export async function verifyBillingEventReplay(storage: IStorage) {
  const accountId = "width-" + randomUUID().slice(0, 12);
  const prefix = "commercial:billing-event:";
  const snapshot = async () => (await storage.listSystemSettings("commercial:"))
    .filter(row => row.value.includes(accountId)).sort((a, b) => a.key.localeCompare(b.key));
  const events = async () => (await snapshot()).filter(row => row.key.startsWith(prefix));
  const checkout = await createCheckoutSession(storage, accountId, "premium_annual");
  const complete = () => completeTestCheckoutSession(storage, checkout.sessionId);
  const [first, retry] = await Promise.all([complete(), complete()]);
  assert.equal(first.session.status, "completed");
  assert.equal(first.subscription.subscriptionId, retry.subscription.subscriptionId);
  assert.equal(first.entitlement.planId, "premium");
  const payment = await snapshot();
  await complete();
  assert.deepEqual(await snapshot(), payment);
  assert.equal((await events()).length, 1);
  assert.equal(JSON.parse((await events())[0].value).event.providerEventId, `evt_checkout_${checkout.sessionId}`);

  const longId = "x".repeat(108) + randomUUID().slice(0, 12);
  const renew = { eventType: "subscription.renewed" as const, providerEventId: longId };
  await simulateBillingProviderEvent(storage, accountId, renew);
  const renewed = await snapshot();
  await simulateBillingProviderEvent(storage, accountId, { ...renew, now: new Date("2090-06-01") });
  assert.deepEqual(await snapshot(), renewed, "retry must not extend the term or append an audit record");
  const refund = { provider: "test-provider", providerEventId: longId.slice(0, -1) + "z", accountId,
    eventType: "subscription.refunded" as const, planId: "premium" as const };
  assert.equal((await applyBillingEvent(storage, refund)).idempotent, false);
  assert.equal((await applyBillingEvent(storage, refund)).idempotent, true);
  assert.equal((await events()).length, 3, "distinct long IDs with a common prefix must not alias");
  await cancelBillingSubscription(storage, accountId, { atPeriodEnd: false });
  const cancelled = await snapshot();
  await cancelBillingSubscription(storage, accountId, { atPeriodEnd: false });
  assert.deepEqual(await snapshot(), cancelled);
  assert.equal((await events()).length, 4);
  assert.ok((await events()).every(row => row.key.length <= 64));

  const legacy = { ...refund, provider: "test", providerEventId: accountId.padEnd(34, "0") };
  const key = prefix + legacy.provider + ":" + legacy.providerEventId;
  assert.equal(key.length, 64);
  await storage.setSystemSetting(key, JSON.stringify({ event: legacy }));
  assert.equal((await applyBillingEvent(storage, legacy)).idempotent, true);
  assert.equal((await events()).length, 5);
  await purgeCommercialState(storage, accountId);
  assert.deepEqual(await events(), []);
}
