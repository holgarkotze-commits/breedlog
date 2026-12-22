import crypto from "crypto";
import { z } from "zod";
import type { IStorage } from "./storage";
import type { InsertAnimal } from "@shared/schema";
import type { PaymentTransaction } from "./paytoday-types";
import {
  BREEDLOG_PLANS,
  BREEDLOG_PRICING_VERSION,
  getBreedLogPlan,
  monthWindowKey,
  effectivePaidAccess,
  paidTermTime,
  type BreedLogPlanId,
  type VerifiedRenewalFailure,
} from "@shared/commercial";

const ENTITLEMENT_PREFIX = "commercial:entitlement:";
const USAGE_PREFIX = "commercial:usage:";
const BILLING_EVENT_PREFIX = "commercial:billing-event:";
const BILLING_SUBSCRIPTION_PREFIX = "commercial:subscription:";
const BILLING_CHECKOUT_PREFIX = "commercial:checkout:";
const BILLING_PORTAL_PREFIX = "commercial:portal:";
const BILLING_AUDIT_PREFIX = "commercial:audit:";
// Separate permanent marker for master-simulation workspaces.
// This key is written by setInternalTestEntitlement and is never overwritten
// by billing events or normal entitlement updates.  getEntitlementState checks
// it first so the internal-test bypass survives server restarts and billing
// event replay without depending on the billing entitlement key.
const MASTER_WORKSPACE_PREFIX = "commercial:master_workspace:";

type BillingSettings = Pick<IStorage, "getSystemSetting" | "setSystemSetting">;
type SimulatorSettings = BillingSettings & Pick<PaymentTransaction, "hasPaymentOrder">;

async function simulatorTransaction<T>(storage: IStorage, accountId: string,
  run: (settings: SimulatorSettings) => Promise<T>): Promise<T> {
  let denial: EntitlementDeniedError | undefined;
  try {
    return await storage.paymentTransaction(accountId, async tx => {
      try {
        // Never call the outer storage or start a nested payment transaction
        // from a locked simulator operation. All settings/audit writes stage
        // on the same connection and roll back together on any failure.
        return await run({ getSystemSetting: key => tx.getSetting(key),
          setSystemSetting: (key, value) => tx.setSetting(key, value),
          hasPaymentOrder: () => tx.hasPaymentOrder() });
      } catch (error) {
        if (error instanceof EntitlementDeniedError) denial = error;
        throw error;
      }
    });
  } catch (error) {
    // SQL sanitizes transaction errors. Preserve only our safe business denial
    // after rollback; database/provider diagnostics remain redacted.
    throw denial ?? error;
  }
}

export class EntitlementDeniedError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 403,
  ) {
    super(message);
    this.name = "EntitlementDeniedError";
  }
}

export const billingEventSchema = z.object({
  provider: z.string().min(1).max(40),
  providerEventId: z.string().min(1).max(120),
  accountId: z.string().min(1).max(160),
  eventType: z.enum([
    "subscription.created",
    "subscription.renewed",
    "subscription.cancelled",
    "subscription.grace_period",
    "subscription.payment_failed",
    "subscription.refunded",
    "subscription.reversed",
    "subscription.expired",
  ]),
  planId: z.enum(["free", "premium"]).optional(),
  paidUntil: z.string().datetime().optional(),
  billingPeriod: z.enum(["monthly", "annual"]).optional(),
  effectiveAt: z.string().datetime().optional(),
  subscriptionId: z.string().max(160).optional(),
  customerId: z.string().max(160).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export type BillingEvent = z.infer<typeof billingEventSchema>;

export type EntitlementState = {
  accountId: string;
  planId: BreedLogPlanId;
  status: "active" | "grace_period" | "cancelled" | "payment_failed" | "refunded" | "expired";
  source: "default_free" | "billing_event" | "manual_admin" | "internal_test";
  pricingVersion: string;
  subscriptionId?: string;
  customerId?: string;
  effectiveAt: string;
  updatedAt: string;
  paidUntil?: string;
  renewalFailure?: VerifiedRenewalFailure;
  billingPeriod?: "monthly" | "annual";
  cancelAtPeriodEnd?: boolean;
  graceUntil?: string;
  paymentOrderId?: string;
};

export type UsageState = {
  accountId: string;
  month: string;
  aiActions: number;
  individualPdfExports: number;
  batchPdfExports: number;
  manualBackups: string[];
};

export type DowngradeProjection<T extends { id: number; createdAt?: Date | string | null; status?: string | null }> = {
  visible: T[];
  hidden: T[];
  rule: "first_30_active_with_inactive_history";
};

export type BillingProductCode = "premium_monthly" | "premium_annual" | "addon_pdf_250";

export type BillingCatalogEntry = {
  productCode: BillingProductCode;
  planId: BreedLogPlanId;
  billingPeriod: "monthly" | "annual" | "addon";
  amountNad: number;
  currency: "NAD";
  addOnUnits?: { individualPdfExports: number };
};

export type BillingCheckoutSession = {
  sessionId: string;
  accountId: string;
  provider: string;
  productCode: BillingProductCode;
  status: "pending" | "completed" | "expired";
  checkoutUrl: string;
  returnUrl?: string;
  cancelUrl?: string;
  createdAt: string;
  completedAt?: string;
  metadata?: Record<string, unknown>;
};

export type BillingPortalSession = {
  sessionId: string;
  accountId: string;
  provider: string;
  url: string;
  createdAt: string;
};

export type BillingSubscriptionState = {
  accountId: string;
  provider: string;
  subscriptionId: string;
  customerId: string;
  productCode: BillingProductCode;
  planId: BreedLogPlanId;
  billingPeriod: "monthly" | "annual";
  status: "pending" | "active" | "grace_period" | "payment_failed" | "cancelled" | "refunded" | "expired";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  renewalFailure?: VerifiedRenewalFailure;
  graceUntil?: string;
  renewalMode?: "customer_initiated" | "recurring";
  autoRenew?: boolean;
  cancelAtPeriodEnd: boolean;
  addOns: string[];
  updatedAt: string;
};

export type BillingAuditEntry = {
  auditId: string;
  accountId: string;
  eventType: string;
  createdAt: string;
  payload: Record<string, unknown>;
};

type BillingAddOnUnits = {
  individualPdfExports: number;
};

export const BILLING_CATALOG: Record<BillingProductCode, BillingCatalogEntry> = {
  premium_monthly: {
    productCode: "premium_monthly",
    planId: "premium",
    billingPeriod: "monthly",
    amountNad: 79.99,
    currency: "NAD",
  },
  premium_annual: {
    productCode: "premium_annual",
    planId: "premium",
    billingPeriod: "annual",
    amountNad: 799,
    currency: "NAD",
  },
  addon_pdf_250: {
    productCode: "addon_pdf_250",
    planId: "premium",
    billingPeriod: "addon",
    amountNad: 75,
    currency: "NAD",
    addOnUnits: { individualPdfExports: 250 },
  },
};

function getBillingAddOnUnits(addOns: string[]): BillingAddOnUnits {
  return addOns.reduce<BillingAddOnUnits>((totals, code) => {
    const catalog = BILLING_CATALOG[code as BillingProductCode];
    if (!catalog?.addOnUnits) return totals;
    return {
      individualPdfExports: totals.individualPdfExports + (catalog.addOnUnits.individualPdfExports ?? 0),
    };
  }, {
    individualPdfExports: 0,
  });
}

function settingKeyForEntitlement(accountId: string): string {
  return `${ENTITLEMENT_PREFIX}${accountId}`;
}

function settingKeyForMasterWorkspace(accountId: string): string {
  return `${MASTER_WORKSPACE_PREFIX}${accountId}`;
}

function settingKeyForUsage(accountId: string, month: string): string {
  return `${USAGE_PREFIX}${accountId}:${month}`;
}

function settingKeyForBillingEvent(provider: string, providerEventId: string): string {
  const legacy = `${BILLING_EVENT_PREFIX}${provider}:${providerEventId}`;
  // Keep every previously storable key readable. Longer IDs use a colon-free
  // suffix so they cannot collide with the legacy provider:event namespace.
  if (Array.from(legacy).length <= 64) return legacy;
  const digest = crypto.createHash("sha256").update(JSON.stringify([provider, providerEventId])).digest("base64url");
  return BILLING_EVENT_PREFIX + digest.slice(0, 64 - BILLING_EVENT_PREFIX.length);
}

function settingKeyForSubscription(accountId: string): string {
  return `${BILLING_SUBSCRIPTION_PREFIX}${accountId}`;
}

function settingKeyForCheckoutSession(sessionId: string): string {
  return `${BILLING_CHECKOUT_PREFIX}${sessionId}`;
}

function settingKeyForPortalSession(sessionId: string): string {
  return `${BILLING_PORTAL_PREFIX}${sessionId}`;
}

function settingKeyForBillingAudit(auditId: string): string {
  return `${BILLING_AUDIT_PREFIX}${auditId}`;
}

function parseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  return JSON.parse(raw) as T;
}

function periodEnd(start: Date, billingPeriod: "monthly" | "annual"): Date {
  const next = new Date(start);
  if (billingPeriod === "monthly") next.setUTCMonth(next.getUTCMonth() + 1);
  else next.setUTCFullYear(next.getUTCFullYear() + 1);
  return next;
}

async function createBillingAuditEntry(storage: BillingSettings, accountId: string, eventType: string, payload: Record<string, unknown>) {
  const auditId = `bill_${crypto.randomUUID().slice(0, 12)}`;
  const entry: BillingAuditEntry = {
    auditId,
    accountId,
    eventType,
    createdAt: new Date().toISOString(),
    payload,
  };
  await storage.setSystemSetting(settingKeyForBillingAudit(auditId), JSON.stringify(entry), "Billing audit entry");
  return entry;
}

export async function getEntitlementState(storage: BillingSettings, accountId: string, at = new Date()): Promise<EntitlementState> {
  // Check the permanent master-workspace marker first.  This key is written by
  // setInternalTestEntitlement at activation time and is never overwritten by
  // billing events.  Checking it here makes internal-test bypass survive server
  // restarts, billing event replay, and account state resets.
  const masterMarker = await storage.getSystemSetting(settingKeyForMasterWorkspace(accountId));
  if (masterMarker === "1") {
    const stored = await storage.getSystemSetting(settingKeyForEntitlement(accountId));
    const existing = stored ? (JSON.parse(stored) as EntitlementState) : null;
    // If stored entitlement is already internal_test return it unchanged.
    if (existing?.source === "internal_test") return existing;
    // Otherwise rebuild it now (e.g. after a billing event overwrote the key).
    const now = new Date().toISOString();
    const rebuilt: EntitlementState = {
      accountId,
      planId: "free",
      status: "active",
      source: "internal_test",
      pricingVersion: BREEDLOG_PRICING_VERSION,
      effectiveAt: existing?.effectiveAt ?? now,
      updatedAt: now,
    };
    await storage.setSystemSetting(
      settingKeyForEntitlement(accountId),
      JSON.stringify(rebuilt),
      "Internal test entitlement — rebuilt from master-workspace marker",
    );
    return rebuilt;
  }

  const raw = await storage.getSystemSetting(settingKeyForEntitlement(accountId));
  if (raw) {
    const state = JSON.parse(raw) as EntitlementState;
    return effectivePaidAccess(state, at);
  }
  const now = new Date().toISOString();
  return {
    accountId,
    planId: "free",
    status: "active",
    source: "default_free",
    pricingVersion: BREEDLOG_PRICING_VERSION,
    effectiveAt: now,
    updatedAt: now,
  };
}

export async function setEntitlementState(storage: BillingSettings, state: EntitlementState): Promise<EntitlementState> {
  const normalized: EntitlementState = {
    ...state,
    pricingVersion: BREEDLOG_PRICING_VERSION,
    updatedAt: new Date().toISOString(),
  };
  await storage.setSystemSetting(
    settingKeyForEntitlement(state.accountId),
    JSON.stringify(normalized),
    "Server-authoritative BreedLog entitlement state",
  );
  return normalized;
}

export async function getUsageState(storage: IStorage, accountId: string, now = new Date()): Promise<UsageState> {
  const month = monthWindowKey(now);
  return parseJson(await storage.getSystemSetting(settingKeyForUsage(accountId, month)), {
    accountId,
    month,
    aiActions: 0,
    individualPdfExports: 0,
    batchPdfExports: 0,
    manualBackups: [],
  });
}

export async function saveUsageState(storage: IStorage, usage: UsageState): Promise<void> {
  await storage.setSystemSetting(
    settingKeyForUsage(usage.accountId, usage.month),
    JSON.stringify(usage),
    "Server-authoritative BreedLog monthly usage counters",
  );
}

export async function listBillingAuditEntries(storage: IStorage, accountId: string): Promise<BillingAuditEntry[]> {
  const rows = await storage.listSystemSettings(BILLING_AUDIT_PREFIX);
  return rows
    .map((row) => JSON.parse(row.value) as BillingAuditEntry)
    .filter((entry) => entry.accountId === accountId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function getBillingSubscriptionState(storage: BillingSettings, accountId: string): Promise<BillingSubscriptionState | null> {
  const raw = await storage.getSystemSetting(settingKeyForSubscription(accountId));
  const state = raw ? JSON.parse(raw) as BillingSubscriptionState & { paymentOrderId?: string } : null;
  if (state?.planId === "premium") {
    const access = effectivePaidAccess({ ...state, paidUntil: state.currentPeriodEnd });
    return { ...state, planId: access.planId, status: access.status, graceUntil: access.graceUntil };
  }
  return state;
}

export async function saveBillingSubscriptionState(storage: BillingSettings, subscription: BillingSubscriptionState): Promise<void> {
  await storage.setSystemSetting(
    settingKeyForSubscription(subscription.accountId),
    JSON.stringify(subscription),
    "Deterministic billing subscription state",
  );
}

async function assertSimulatorMayMutate(storage: SimulatorSettings, accountId: string, provider?: string): Promise<void> {
  // Read raw records: rejection must not rebuild entitlements or write any
  // provisional subscription, idempotency or audit state before this guard.
  const subscription = parseJson<BillingSubscriptionState | null>(await storage.getSystemSetting(settingKeyForSubscription(accountId)), null);
  const entitlement = parseJson<EntitlementState | null>(await storage.getSystemSetting(settingKeyForEntitlement(accountId)), null);
  const protectedOrder = await storage.hasPaymentOrder();
  if (protectedOrder || provider?.toLowerCase() === "paytoday" || subscription?.provider.toLowerCase() === "paytoday" || entitlement?.paymentOrderId) {
    throw new EntitlementDeniedError("UNVERIFIED_PROVIDER", "This provider requires protected order reconciliation.", 403);
  }
}

export async function createCheckoutSession(
  storage: IStorage,
  accountId: string,
  productCode: BillingProductCode,
  options: { provider?: string; returnUrl?: string; cancelUrl?: string; metadata?: Record<string, unknown> } = {},
): Promise<BillingCheckoutSession> {
  const catalog = BILLING_CATALOG[productCode];
  if (productCode === "addon_pdf_250" && !areBillingTestRoutesEnabled()) throw new EntitlementDeniedError("ADDON_SALES_UNAVAILABLE", "PDF add-on sales are awaiting price approval.", 503);
  if (!catalog) {
    throw new EntitlementDeniedError("UNKNOWN_PRODUCT", `Unknown billing product: ${productCode}`, 400);
  }
  const sessionId = `chk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const session: BillingCheckoutSession = {
    sessionId,
    accountId,
    provider: options.provider ?? "test-provider",
    productCode,
    status: "pending",
    checkoutUrl: `https://billing.test.breedlog.local/checkout/${sessionId}`,
    returnUrl: options.returnUrl,
    cancelUrl: options.cancelUrl,
    createdAt: new Date().toISOString(),
    metadata: options.metadata,
  };
  await storage.setSystemSetting(settingKeyForCheckoutSession(sessionId), JSON.stringify(session), "Deterministic checkout session");
  await createBillingAuditEntry(storage, accountId, "checkout.session_created", { sessionId, productCode });
  return session;
}

export async function getCheckoutSession(storage: BillingSettings, sessionId: string): Promise<BillingCheckoutSession | null> {
  const raw = await storage.getSystemSetting(settingKeyForCheckoutSession(sessionId));
  return raw ? JSON.parse(raw) as BillingCheckoutSession : null;
}

export async function createBillingPortalSession(storage: IStorage, accountId: string, provider = "test-provider"): Promise<BillingPortalSession> {
  const sessionId = `portal_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const session: BillingPortalSession = {
    sessionId,
    accountId,
    provider,
    url: `https://billing.test.breedlog.local/portal/${sessionId}`,
    createdAt: new Date().toISOString(),
  };
  await storage.setSystemSetting(settingKeyForPortalSession(sessionId), JSON.stringify(session), "Deterministic billing portal session");
  await createBillingAuditEntry(storage, accountId, "portal.session_created", { sessionId });
  return session;
}

export async function completeTestCheckoutSession(
  storage: IStorage,
  sessionId: string,
  options: { now?: Date } = {},
): Promise<{ session: BillingCheckoutSession; subscription: BillingSubscriptionState; entitlement: EntitlementState }> {
  // Discovery is read-only; re-read and validate ownership under the lock.
  const session = await getCheckoutSession(storage, sessionId);
  if (!session) throw new EntitlementDeniedError("UNKNOWN_CHECKOUT_SESSION", "Checkout session was not found.", 404);
  return simulatorTransaction(storage, session.accountId, locked => completeTestCheckoutSessionLocked(locked, sessionId, session.accountId, options));
}

async function completeTestCheckoutSessionLocked(storage: SimulatorSettings, sessionId: string, accountId: string,
  options: { now?: Date }) {
  const session = await getCheckoutSession(storage, sessionId);
  if (session && session.accountId !== accountId) throw new EntitlementDeniedError("CHECKOUT_ACCOUNT_CHANGED", "Checkout ownership changed.", 409);
  if (!session) {
    throw new EntitlementDeniedError("UNKNOWN_CHECKOUT_SESSION", "Checkout session was not found.", 404);
  }
  await assertSimulatorMayMutate(storage, session.accountId, session.provider);
  const currentEntitlement = await getEntitlementState(storage, session.accountId);
  if (session.provider !== "test-provider" || currentEntitlement.paymentOrderId) {
    throw new EntitlementDeniedError("PROTECTED_PAYMENT_ORDER", "A protected annual payment cannot be completed through the simulator.", 403);
  }
  if (session.status === "completed") {
    const subscription = await getBillingSubscriptionState(storage, session.accountId);
    if (!subscription) {
      throw new EntitlementDeniedError("SUBSCRIPTION_MISSING", "Checkout completed without a subscription record.", 500);
    }
    return { session, subscription, entitlement: await getEntitlementState(storage, session.accountId) };
  }
  const catalog = BILLING_CATALOG[session.productCode];
  if (catalog.billingPeriod === "addon") {
    const existingSubscription = await getBillingSubscriptionState(storage, session.accountId);
    if (!existingSubscription || existingSubscription.planId !== "premium") {
      throw new EntitlementDeniedError(
        "ADDON_REQUIRES_PREMIUM",
        "Quota add-ons require an active Premium subscription.",
        403,
      );
    }
    const completedAt = (options.now ?? new Date()).toISOString();
    const updatedSubscription: BillingSubscriptionState = {
      ...existingSubscription,
      addOns: [...existingSubscription.addOns, session.productCode],
      updatedAt: completedAt,
    };
    await saveBillingSubscriptionState(storage, updatedSubscription);
    await createBillingAuditEntry(storage, session.accountId, "checkout.addon_completed", { sessionId, productCode: session.productCode });
    const completedSession = { ...session, status: "completed" as const, completedAt };
    await storage.setSystemSetting(settingKeyForCheckoutSession(sessionId), JSON.stringify(completedSession), "Completed deterministic checkout session");
    return {
      session: completedSession,
      subscription: updatedSubscription,
      entitlement: await getEntitlementState(storage, session.accountId),
    };
  }

  const now = options.now ?? new Date();
  const currentPeriodStart = now.toISOString();
  const currentPeriodEnd = periodEnd(now, catalog.billingPeriod).toISOString();
  const subscription: BillingSubscriptionState = {
    accountId: session.accountId,
    provider: session.provider,
    subscriptionId: `sub_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    customerId: `cus_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    productCode: session.productCode,
    planId: catalog.planId,
    billingPeriod: catalog.billingPeriod,
    status: "active",
    currentPeriodStart,
    currentPeriodEnd,
    cancelAtPeriodEnd: false,
    addOns: [],
    updatedAt: now.toISOString(),
  };
  await saveBillingSubscriptionState(storage, subscription);
  const entitlement = (await applyBillingEventLocked(storage, {
    provider: session.provider,
    providerEventId: `evt_checkout_${sessionId}`,
    accountId: session.accountId,
    eventType: "subscription.created",
    planId: subscription.planId,
    subscriptionId: subscription.subscriptionId,
    customerId: subscription.customerId,
    effectiveAt: now.toISOString(),
    metadata: { sessionId, productCode: session.productCode },
  })).entitlement;
  const completedSession = { ...session, status: "completed" as const, completedAt: now.toISOString() };
  await storage.setSystemSetting(settingKeyForCheckoutSession(sessionId), JSON.stringify(completedSession), "Completed deterministic checkout session");
  await createBillingAuditEntry(storage, session.accountId, "checkout.completed", { sessionId, subscriptionId: subscription.subscriptionId, productCode: session.productCode });
  return { session: completedSession, subscription, entitlement };
}

export async function cancelBillingSubscription(
  storage: IStorage,
  accountId: string,
  options: { atPeriodEnd?: boolean; now?: Date } = {},
): Promise<BillingSubscriptionState> {
  return simulatorTransaction(storage, accountId, locked => cancelBillingSubscriptionLocked(locked, accountId, options));
}

async function cancelBillingSubscriptionLocked(storage: SimulatorSettings, accountId: string, options: { atPeriodEnd?: boolean; now?: Date }) {
  const subscription = await getBillingSubscriptionState(storage, accountId);
  if (!subscription) {
    throw new EntitlementDeniedError("SUBSCRIPTION_NOT_FOUND", "No active billing subscription exists for this account.", 404);
  }
  if (subscription.provider === "paytoday") {
    throw new EntitlementDeniedError("ONCE_OFF_ANNUAL", "Once-off annual access expires automatically; there is no recurring charge to cancel.", 409);
  }
  await assertSimulatorMayMutate(storage, accountId, subscription.provider);
  const now = options.now ?? new Date();
  if (options.atPeriodEnd === false && subscription.status === "cancelled") return subscription;
  const updated: BillingSubscriptionState = {
    ...subscription,
    cancelAtPeriodEnd: options.atPeriodEnd !== false,
    status: options.atPeriodEnd === false ? "cancelled" : subscription.status,
    updatedAt: now.toISOString(),
  };
  await saveBillingSubscriptionState(storage, updated);
  await createBillingAuditEntry(storage, accountId, "subscription.cancel_requested", { atPeriodEnd: updated.cancelAtPeriodEnd });
  if (options.atPeriodEnd === false) {
    await applyBillingEventLocked(storage, {
      provider: updated.provider,
      providerEventId: `evt_cancel_${updated.subscriptionId}_${now.getTime()}`,
      accountId,
      eventType: "subscription.cancelled",
      planId: updated.planId,
      subscriptionId: updated.subscriptionId,
      customerId: updated.customerId,
      effectiveAt: now.toISOString(),
    });
  }
  return updated;
}

export async function simulateBillingProviderEvent(
  storage: IStorage,
  accountId: string,
  input: { eventType: BillingEvent["eventType"]; providerEventId?: string; now?: Date },
) {
  return simulatorTransaction(storage, accountId, locked => simulateBillingProviderEventLocked(locked, accountId, input));
}

async function simulateBillingProviderEventLocked(storage: SimulatorSettings, accountId: string,
  input: { eventType: BillingEvent["eventType"]; providerEventId?: string; now?: Date }) {
  await assertSimulatorMayMutate(storage, accountId);
  const subscription = await getBillingSubscriptionState(storage, accountId);
  const now = input.now ?? new Date();
  const provider = subscription?.provider ?? "test-provider";
  const providerEventId = input.providerEventId ??
    `evt_${input.eventType}_${now.getTime()}_${crypto.createHash("sha256").update(accountId).digest("base64url")}`;
  // Deduplicate before updating the term or audit trail, under the same lock.
  if (await storage.getSystemSetting(settingKeyForBillingEvent(provider, providerEventId))) {
    return { entitlement: await getEntitlementState(storage, accountId), subscription };
  }
  const planId = subscription && input.eventType === "subscription.renewed"
    ? BILLING_CATALOG[subscription.productCode]?.planId ?? subscription.planId
    : subscription?.planId ?? "free";
  const nextSubscription: BillingSubscriptionState | null = subscription
    ? {
        ...subscription,
        planId,
        status:
          input.eventType === "subscription.grace_period" ? "grace_period"
          : input.eventType === "subscription.payment_failed" ? "payment_failed"
          : input.eventType === "subscription.cancelled" ? "cancelled"
          : input.eventType === "subscription.refunded" || input.eventType === "subscription.reversed" ? "refunded"
          : input.eventType === "subscription.expired" ? "expired"
          : "active",
        currentPeriodStart: input.eventType === "subscription.renewed" ? now.toISOString() : subscription.currentPeriodStart,
        currentPeriodEnd:
          input.eventType === "subscription.renewed"
            ? periodEnd(now, subscription.billingPeriod).toISOString()
            : subscription.currentPeriodEnd,
        updatedAt: now.toISOString(),
      }
    : null;
  if (nextSubscription) {
    await saveBillingSubscriptionState(storage, nextSubscription);
  }
  const entitlement = (await applyBillingEventLocked(storage, {
    provider, providerEventId,
    accountId,
    eventType: input.eventType,
    planId,
    subscriptionId: subscription?.subscriptionId,
    customerId: subscription?.customerId,
    effectiveAt: now.toISOString(),
    metadata: { simulated: true },
  })).entitlement;
  await createBillingAuditEntry(storage, accountId, input.eventType, { effectiveAt: now.toISOString() });
  return { entitlement, subscription: nextSubscription };
}

/**
 * Returns true when the account is the internal BreedLog test account.
 * Internal test accounts bypass all plan-based product limits but remain
 * fully user-isolated (no access to other workspaces, no admin authority).
 */
export function isInternalTestEntitlement(entitlement: EntitlementState): boolean {
  return entitlement.source === "internal_test";
}

/**
 * Grants internal_test entitlement to an account.
 * Must only be called server-side from the device-activation path after
 * isMasterSimulationCode() confirms the access code.
 * Does NOT create a billing subscription or admin record.
 */
export async function setInternalTestEntitlement(storage: IStorage, accountId: string): Promise<EntitlementState> {
  const now = new Date().toISOString();
  const state: EntitlementState = {
    accountId,
    planId: "free",          // not a paid account — limits bypassed by source check
    status: "active",
    source: "internal_test",
    pricingVersion: BREEDLOG_PRICING_VERSION,
    effectiveAt: now,
    updatedAt: now,
  };
  // Write the entitlement key (same as normal entitlements).
  await storage.setSystemSetting(
    settingKeyForEntitlement(accountId),
    JSON.stringify(state),
    "Internal test entitlement — all product limits bypassed, no billing",
  );
  // Write a SEPARATE permanent marker key that is never overwritten by billing
  // events or account resets.  getEntitlementState checks this key first so
  // the internal-test bypass is re-derived reliably after a server restart or
  // if a billing event has accidentally overwritten the entitlement key.
  await storage.setSystemSetting(
    settingKeyForMasterWorkspace(accountId),
    "1",
    "Permanent master-workspace identity marker — do not delete",
  );
  return state;
}

// Unknown or missing statuses cannot bypass the limit via a raw import.
const historyStatuses = new Set(["inactive", "culled", "sold", "dead", "lost", "deceased", "transferred"]);
function countsAsActive(status?: string | null): boolean {
  return !historyStatuses.has(status ?? "active");
}

export async function assertCanCreateAnimal(storage: IStorage, accountId: string): Promise<void> {
  const entitlement = await getEntitlementState(storage, accountId);
  if (isInternalTestEntitlement(entitlement)) return; // internal test — unlimited animals
  const plan = getBreedLogPlan(entitlement.planId);
  const activeLimit = plan.limits.activeAnimals;
  if (activeLimit === "unlimited") return;
  const animals = await storage.getAnimals(accountId);
  const count = animals.filter(animal => countsAsActive(animal.status)).length;
  if (count >= activeLimit) {
    throw new EntitlementDeniedError(
      "ACTIVE_ANIMAL_LIMIT_REACHED",
      `Free accounts may have up to ${activeLimit} active animals. Inactive history is retained.`,
    );
  }
}

/** One account lock covers the count, duplicate replay lookup and committed insert. */
export async function createAnimalWithinLimit(
  storage: IStorage, accountId: string, input: Omit<InsertAnimal, "userId">,
) {
  return storage.withAnimalWriteLock(accountId, async locked => {
    if (input.clientId) {
      const existing = await locked.getAnimalByClientId(accountId, input.clientId);
      if (existing) return { animal: existing, created: false };
    }
    if (countsAsActive(input.status)) await assertCanCreateAnimal(locked, accountId);
    return { animal: await locked.createAnimal(accountId, input), created: true };
  });
}

/** Re-read status under the same lock used by creates and import rows. */
export async function updateAnimalWithinLimit(
  storage: IStorage, accountId: string, animalId: number, input: Partial<Omit<InsertAnimal, "userId">>,
) {
  return storage.withAnimalWriteLock(accountId, async locked => {
    const existing = await locked.getAnimal(accountId, animalId);
    if (!existing) return undefined;
    if (!countsAsActive(existing.status) && input.status !== undefined && countsAsActive(input.status)) {
      await assertCanCreateAnimal(locked, accountId);
    }
    return locked.updateAnimal(accountId, animalId, input);
  });
}

export function projectDowngradedAnimalVisibility<T extends { id: number; createdAt?: Date | string | null; status?: string | null }>(
  animals: T[],
): DowngradeProjection<T> {
  const registeredAnimals = animals.filter(animal => countsAsActive(animal.status)).sort((a, b) => {
    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return aTime - bTime || a.id - b.id;
  });
  const visibleIds = new Set(registeredAnimals
    .slice(0, BREEDLOG_PLANS.free.limits.activeAnimals as number)
    .map(animal => animal.id));
  for (const animal of animals) {
    if (!countsAsActive(animal.status)) visibleIds.add(animal.id);
  }
  return {
    visible: animals.filter((animal) => visibleIds.has(animal.id)),
    hidden: animals.filter((animal) => !visibleIds.has(animal.id)),
    rule: "first_30_active_with_inactive_history",
  };
}

export function getDowngradeVisibleAnimalIdSet<T extends { id: number; createdAt?: Date | string | null; status?: string | null }>(
  animals: T[],
): Set<number> {
  return new Set(projectDowngradedAnimalVisibility(animals).visible.map((animal) => animal.id));
}

export async function reserveUsage(
  storage: IStorage,
  accountId: string,
  kind: "aiActions" | "individualPdfExports" | "batchPdfExports" | "manualBackups",
  now = new Date(),
): Promise<UsageState> {
  const entitlement = await getEntitlementState(storage, accountId);
  if (isInternalTestEntitlement(entitlement)) {
    // Internal test — tracking only, no quota enforcement
    return getUsageState(storage, accountId, now);
  }
  const plan = getBreedLogPlan(entitlement.planId);
  const usage = await getUsageState(storage, accountId, now);
  const subscription = entitlement.planId === "premium" ? await getBillingSubscriptionState(storage, accountId) : null;
  const addOnUnits = getBillingAddOnUnits(subscription?.addOns ?? []);

  if (kind === "manualBackups") {
    if (plan.limits.manualBackups === "rolling_7_day") {
      const sevenDaysAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
      usage.manualBackups = usage.manualBackups.filter((stamp) => new Date(stamp).getTime() > sevenDaysAgo);
      if (usage.manualBackups.length >= 1) {
        throw new EntitlementDeniedError(
          "MANUAL_BACKUP_LIMIT_REACHED",
          "Free accounts can create one manual .breedlogbackup in a rolling seven-day window.",
        );
      }
    }
    usage.manualBackups.push(now.toISOString());
    await saveUsageState(storage, usage);
    return usage;
  }

  const limit =
    kind === "aiActions"
      ? plan.limits.aiActionsPerMonth
      : kind === "individualPdfExports"
        ? plan.limits.individualPdfExportsPerMonth + addOnUnits.individualPdfExports
        : plan.limits.batchPdfExportsPerMonth;
  if (limit !== "fair_use" && usage[kind] >= limit) {
    throw new EntitlementDeniedError(
      `${kind.toUpperCase()}_LIMIT_REACHED`,
      `${plan.displayName} accounts have reached the ${kind} monthly quota.`,
    );
  }
  usage[kind] += 1;
  await saveUsageState(storage, usage);
  return usage;
}

export async function purgeCommercialState(storage: IStorage, accountId: string): Promise<void> {
  await storage.deleteSystemSetting(settingKeyForEntitlement(accountId));
  await storage.deleteSystemSetting(settingKeyForSubscription(accountId));
  // Delete the user's AI chat memory on account purge
  await storage.deleteSystemSetting(`breedlog:ai-memory:${accountId}`);

  for (const row of await storage.listSystemSettings(`${USAGE_PREFIX}${accountId}:`)) {
    await storage.deleteSystemSetting(row.key);
  }
  for (const row of await storage.listSystemSettings(BILLING_AUDIT_PREFIX)) {
    const entry = JSON.parse(row.value) as BillingAuditEntry;
    if (entry.accountId === accountId) {
      await storage.deleteSystemSetting(row.key);
    }
  }
  for (const row of await storage.listSystemSettings(BILLING_CHECKOUT_PREFIX)) {
    const session = JSON.parse(row.value) as BillingCheckoutSession;
    if (session.accountId === accountId) {
      await storage.deleteSystemSetting(row.key);
    }
  }
  for (const row of await storage.listSystemSettings(BILLING_PORTAL_PREFIX)) {
    const session = JSON.parse(row.value) as BillingPortalSession;
    if (session.accountId === accountId) {
      await storage.deleteSystemSetting(row.key);
    }
  }
  for (const row of await storage.listSystemSettings(BILLING_EVENT_PREFIX)) {
    const payload = JSON.parse(row.value) as { event?: BillingEvent };
    if (payload.event?.accountId === accountId) {
      await storage.deleteSystemSetting(row.key);
    }
  }
}

// Test billing routes mint entitlements without a signed provider event, so
// they must be impossible to enable in production: NODE_ENV=test always has
// them, BILLING_TEST_ROUTES=1 opts in for dev/staging only.
export function areBillingTestRoutesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === "test") return true;
  return env.BILLING_TEST_ROUTES === "1" && env.NODE_ENV !== "production";
}

export function verifyBillingSignature(rawBody: string | Buffer, signature: string | undefined, secret: string | undefined): boolean {
  if (!secret) return process.env.NODE_ENV !== "production" && signature === "test-signature";
  if (!signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  if (signature.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

export async function applyBillingEvent(storage: IStorage, event: BillingEvent): Promise<{ idempotent: boolean; entitlement: EntitlementState }> {
  return simulatorTransaction(storage, event.accountId, locked => applyBillingEventLocked(locked, event));
}

async function applyBillingEventLocked(storage: SimulatorSettings, event: BillingEvent): Promise<{ idempotent: boolean; entitlement: EntitlementState }> {
  // PayToday has no verified webhook protocol. It can ONLY enter through
  // protected stored-intent lookup and the transactional annual reconciler.
  await assertSimulatorMayMutate(storage, event.accountId, event.provider);
  const eventKey = settingKeyForBillingEvent(event.provider, event.providerEventId);
  const existing = await storage.getSystemSetting(eventKey);
  if (existing) {
    return { idempotent: true, entitlement: await getEntitlementState(storage, event.accountId) };
  }

  // Never let a billing event overwrite an internal-test workspace.
  const masterMarkerKey = settingKeyForMasterWorkspace(event.accountId);
  const masterMarker = await storage.getSystemSetting(masterMarkerKey);
  if (masterMarker === "1") {
    return { idempotent: false, entitlement: await getEntitlementState(storage, event.accountId) };
  }

  const now = new Date().toISOString();
  const existingEntitlement = await getEntitlementState(storage, event.accountId);
  let nextPlan: BreedLogPlanId =
    event.eventType === "subscription.refunded" ||
    event.eventType === "subscription.reversed" ||
    event.eventType === "subscription.cancelled" ||
    event.eventType === "subscription.expired"
      ? "free"
      : event.planId ?? existingEntitlement.planId;
  const nextStatus: EntitlementState["status"] =
    event.eventType === "subscription.grace_period" ? "grace_period"
    : event.eventType === "subscription.cancelled" ? "cancelled"
    : event.eventType === "subscription.payment_failed" ? "payment_failed"
    : event.eventType === "subscription.refunded" ? "refunded"
    : event.eventType === "subscription.reversed" ? "refunded"
    : event.eventType === "subscription.expired" ? "expired"
    : "active";

  const raw = await storage.getSystemSetting(settingKeyForEntitlement(event.accountId));
  const previous = raw ? JSON.parse(raw) as EntitlementState : existingEntitlement;
  const settlement = ["subscription.created", "subscription.renewed"].includes(event.eventType);
  const storedSub = await storage.getSystemSetting(settingKeyForSubscription(event.accountId));
  const ownedSub = storedSub ? JSON.parse(storedSub) as BillingSubscriptionState : null;
  if (!settlement && ["subscription.payment_failed", "subscription.grace_period"].includes(event.eventType)) nextPlan = previous.planId;

  const paidUntil = settlement ? event.paidUntil ?? ownedSub?.currentPeriodEnd : previous.paidUntil;
  const billingPeriod = settlement ? event.billingPeriod ?? ownedSub?.billingPeriod : previous.billingPeriod;
  let renewalFailure = settlement ? undefined : previous.renewalFailure;
  // Generic events are simulator-only at the HTTP boundary. A grace status
  // alone is not payment-failure proof; an owned due period is indispensable.
  const due = Date.parse(paidUntil ?? "");
  const observed = Date.parse(event.effectiveAt ?? now);
  if (event.eventType === "subscription.payment_failed" && billingPeriod === "monthly" &&
      event.subscriptionId && event.subscriptionId === previous.subscriptionId && ownedSub?.subscriptionId === event.subscriptionId &&
      ownedSub.currentPeriodEnd === paidUntil && !ownedSub.cancelAtPeriodEnd && !["refunded", "cancelled"].includes(previous.status) &&
      Number.isFinite(due) && observed >= due && observed <= Date.now()) {
    renewalFailure = previous.renewalFailure?.verified === true && previous.renewalFailure.paidPeriodId === (previous.paymentOrderId ?? event.subscriptionId) &&
      previous.renewalFailure.dueAt === paidUntil && previous.renewalFailure.renewalOrderId && paidTermTime(previous.renewalFailure.observedAt) >= due &&
      paidTermTime(previous.renewalFailure.observedAt) <= observed ? previous.renewalFailure : {
      verified: true, dueAt: paidUntil!, paidPeriodId: previous.paymentOrderId ?? event.subscriptionId,
      observedAt: event.effectiveAt ?? now, renewalOrderId: event.providerEventId,
    };
  }
  if (ownedSub && renewalFailure) await saveBillingSubscriptionState(storage, { ...ownedSub, renewalFailure });
  const entitlement = await setEntitlementState(storage, {
    accountId: event.accountId,
    planId: nextPlan,
    status: nextStatus,
    source: "billing_event",
    pricingVersion: BREEDLOG_PRICING_VERSION,
    subscriptionId: event.subscriptionId ?? existingEntitlement.subscriptionId,
    customerId: event.customerId ?? existingEntitlement.customerId,
    effectiveAt: event.effectiveAt ?? now,
    paidUntil, billingPeriod, renewalFailure,
    updatedAt: now,
  });
  await storage.setSystemSetting(eventKey, JSON.stringify({ event, appliedAt: now }), "Idempotency record for billing event");
  return { idempotent: false, entitlement: await getEntitlementState(storage, event.accountId) };
}
