import type { Express, RequestHandler } from "express";
import { z } from "zod";
import { getUserId } from "./device-auth";
import type { AnnualPayToday } from "./paytoday-annual";
import { PaymentRejected, PaymentUnavailable } from "./paytoday-types";

const orderSchema = z.string().regex(/^BREEDLOG-[A-F0-9]{32}$/);
const contactSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email().max(254),
  phone: z.string().min(3).max(40),
}).strict();

type Service = Pick<AnnualPayToday, "create" | "reconcile" | "cancel">;

export function requireAnnualService(service?: Service): Service {
  if (!service) throw new PaymentUnavailable();
  return service;
}

export async function createAnnualCheckout(service: Service | undefined, workspace: string, body: unknown) {
  const active = requireAnnualService(service); // fail closed before parsing/storing PII
  const input = z.object({
    provider: z.literal("paytoday"), productCode: z.enum(["premium_annual", "premium_monthly"]),
    currency: z.enum(["NAD", "ZAR", "USD", "GBP", "EUR"]).optional(),
    contact: contactSchema,
  }).strict().parse(body);
  return active.create(workspace, input.contact, { productCode: input.productCode, currency: input.currency });
}

export function registerPayTodayReturns(app: Express, auth: RequestHandler, service?: Service) {
  const handle: RequestHandler = async (req, res) => {
    const browser = service && req.method === "GET" && req.get("Accept")?.includes("text/html");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    try {
      const active = requireAnnualService(service);
      const workspace = getUserId(req);
      if (!workspace) throw new PaymentRejected();
      const id = orderSchema.parse(req.method === "GET" ? req.query.order : req.body?.order);
      // Ignore ALL browser status/amount/token hints. Only the stored intent is
      // looked up server-side. Responses never contain tokens, claims or PII.
      const result = await active.reconcile(workspace, id);
      if (browser) return res.redirect(303, "/settings#premium");
      res.json(result);
    } catch (err) {
      if (browser) return res.redirect(303, "/settings#premium");
      const status = err instanceof PaymentUnavailable ? 503 : 409;
      res.status(status).json({ code: status === 503 ? "PAYMENTS_UNAVAILABLE" : "PAYMENT_NOT_VERIFIED",
        message: status === 503 ? new PaymentUnavailable().message : new PaymentRejected().message });
    }
  };
  if (service) {
    app.post("/api/billing/subscription/cancel", auth, async (req, res) => {
      try {
        const workspace = getUserId(req);
        if (!workspace) throw new PaymentRejected();
        res.setHeader("Cache-Control", "no-store");
        res.json(await service.cancel(workspace));
      } catch (err) {
        const status = err instanceof PaymentUnavailable ? 503 : 409;
        res.status(status).json({ message: status === 503 ? new PaymentUnavailable().message : new PaymentRejected().message });
      }
    });
  }
  // Hosted checkout returns a top-level navigation. Never echo browser
  // parameters or display a JSON receipt. Settings gets status from the ledger.
  app.get("/api/billing/paytoday/return", (req, res, next) => {
    if (service && req.get("Accept")?.includes("text/html") && !getUserId(req)) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      return res.redirect(303, "/settings#premium");
    }
    next();
  }, auth, handle);
  app.post("/api/billing/paytoday/reconcile", auth, handle);
}
