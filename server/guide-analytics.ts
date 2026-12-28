import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { effectivePaidAccess } from "@shared/commercial";
import type { GuideAnalytics, GuideCustomer } from "@shared/guides";
import type { BillingSubscriptionState, EntitlementState } from "./commercial";
import type { IStorage } from "./storage";
import { isNativeAppOrigin } from "./trusted-origins";

export type GuideCounts = { tour: number; manual: number; last: Date };
export type GuideAccount = {
  email: string;
  workspace: string;
  master: boolean;
  entitlement?: string | null;
  subscription?: string | null;
  downloads?: GuideCounts;
};

// Read billing evidence without invoking any write-capable billing helpers.
function paidMembership(row: GuideAccount, now: Date): GuideCustomer["membership"] {
  if (!row.entitlement || !row.subscription) return null;
  try {
    const ent: EntitlementState = JSON.parse(row.entitlement);
    const sub: BillingSubscriptionState = JSON.parse(row.subscription);
    if (ent.accountId !== row.workspace || sub.accountId !== row.workspace ||
        sub.provider !== "paytoday" || ent.source !== "billing_event" ||
        !ent.paymentOrderId || ent.paymentOrderId !== sub.subscriptionId ||
        ent.subscriptionId !== sub.subscriptionId || sub.planId !== "premium" ||
        !["active", "grace_period"].includes(sub.status) ||
        !["monthly", "annual"].includes(sub.billingPeriod) || sub.billingPeriod !== ent.billingPeriod ||
        !ent.paidUntil || sub.currentPeriodEnd !== ent.paidUntil ||
        !(Date.parse(sub.currentPeriodStart) <= now.getTime())) return null;
    const access = effectivePaidAccess(ent, now);
    if (access.planId !== "premium" || (access.status !== "active" && access.status !== "grace_period")) return null;
    return { period: sub.billingPeriod, status: access.status,
      until: access.status === "grace_period" ? access.graceUntil! : ent.paidUntil };
  } catch {
    return null;
  }
}

export function guideReport(accounts: GuideAccount[], guests?: GuideCounts, now = new Date()): GuideAnalytics {
  const anonymous = { tour: guests?.tour ?? 0, manual: guests?.manual ?? 0 };
  const report: GuideAnalytics = { anonymous, totals: { ...anonymous }, free: [], paid: [] };
  for (const row of accounts) {
    if (row.master) continue;
    const membership = paidMembership(row, now);
    const { tour = 0, manual = 0, last } = row.downloads ?? {};
    if (!membership && !last) continue;
    report.totals.tour += tour;
    report.totals.manual += manual;
    report[membership ? "paid" : "free"].push({
      email: row.email, tour, manual, lastDownload: last?.toISOString() ?? null, membership,
    });
  }
  report.free.sort((a, b) => b.lastDownload!.localeCompare(a.lastDownload!));
  report.paid.sort((a, b) => a.membership!.until.localeCompare(b.membership!.until));
  return report;
}

const requestBody = z.object({ guide: z.enum(["tour", "manual"]) }).strict();

export function registerGuideRoutes(app: Express, storage: IStorage, requireAdminPin: RequestHandler) {
  app.post("/api/guide-downloads", async (req, res) => {
    const origin = req.get("origin");
    if (!isNativeAppOrigin(origin) && ((origin && origin !== req.protocol + "://" + req.get("host")) ||
        req.get("sec-fetch-site") === "cross-site")) return res.sendStatus(403);
    const body = requestBody.safeParse(req.body);
    if (!req.is("application/json") || !body.success) return res.sendStatus(400);
    try {
      // Account identity comes only from the validated managed session.
      await storage.recordGuideDownload(req.session.accountId, body.data.guide);
      res.status(204).end();
    } catch {
      res.status(503).end();
    }
  });
  app.get("/api/admin/guide-analytics", requireAdminPin, async (_req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      res.json(await storage.getGuideAnalytics());
    } catch {
      res.status(503).json({ message: "Guide analytics are unavailable." });
    }
  });
}
