import { createPrivateKey, createPublicKey, randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import type { Contact } from "./paytoday-adapter";
import type { AnnualPaymentConfig } from "./paytoday-annual";
import { PaymentRejected, PaymentUnavailable, type PaymentTransact } from "./paytoday-types";
import { isSharedInvoice } from "./paytoday-shared";

const issuer = "https://breedlog.stitchworx.net";
const audience = "https://fmddefensekit.com/api/breedlog/annual";
const returnPrefix = issuer + "/api/billing/paytoday/return?order=";
const orderPattern = /^BREEDLOG-[A-F0-9]{32}$/;
const claim = z.object({ request: z.string().min(1).max(16384) }).strict();

// Only the public half of this dedicated key is installed at FMD. This key
// authenticates a request, never a PayToday response or entitlement.
export function fmdRelay(config: AnnualPaymentConfig, signingKey: string, transact: PaymentTransact,
  network: typeof fetch, now: () => Date, checkoutEnabled: boolean) {
  const key = createPrivateKey(signingKey);
  if (key.asymmetricKeyType !== "ed25519") throw new PaymentRejected();
  const publicKey = createPublicKey(key);
  const merchant = config.offer.merchant;
  async function request(operation: string, fields: object) {
    try {
      const iat = Math.floor(now().getTime() / 1000);
      const token = await new SignJWT({ operation, merchant, ...fields })
        .setProtectedHeader({ alg: "EdDSA", typ: "breedlog-fmd+jwt" })
        .setIssuedAt(iat).setExpirationTime(iat + 45).setJti(randomUUID())
        .setIssuer(issuer).setAudience(audience).sign(key);
      if (token.length > 16384) throw new PaymentRejected();
      const response = await network(audience, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(operation === "ready" ? 3500 : 25_000),
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ request: token }),
      });
      if (operation === "ready" && response.status === 204) return "";
      if (operation === "ready" || response.status !== 200) throw new PaymentRejected();
      // This is the original provider JWT. PayTodayAdapter authenticates it.
      return z.object({ token: z.string().min(1).max(32768) }).strict().parse(await response.json()).token;
    } catch { throw new PaymentRejected(); }
  }
  return {
    async ready() {
      try { await request("ready", { version: config.offer.contractVersion }); }
      catch { throw new PaymentUnavailable(); }
    },
    create(invoice: string, amount: string | number, contact: Contact, returnUrl: string, workspace?: string) {
      const order = returnUrl.slice(returnPrefix.length);
      if (!checkoutEnabled || !workspace || !isSharedInvoice(invoice) || amount !== 799 ||
          !orderPattern.test(order) || returnUrl !== returnPrefix + order) throw new PaymentRejected();
      return request("create", { invoice, order, workspace, amount, currency: "NAD", contact });
    },
    lookup(intent: string, invoice?: string) {
      if (!isSharedInvoice(invoice) || !intent || intent.length > 4096) throw new PaymentRejected();
      return request("lookup", { invoice, intent });
    },
    // FMD calls back over pinned HTTPS before dispatch. The database commit
    // precedes the 204. Ambiguous outcomes stay reserved for reconciliation.
    async claim(body: unknown) {
      if (!checkoutEnabled) throw new PaymentRejected();
      const { payload: p } = await jwtVerify(claim.parse(body).request, publicKey, {
        issuer, audience, algorithms: ["EdDSA"], typ: "breedlog-fmd+jwt", currentDate: now(),
        requiredClaims: ["exp", "iat", "jti"], maxTokenAge: 45,
      });
      const { order, workspace } = p;
      if (p.operation !== "create" || p.merchant !== merchant || p.amount !== 799 || p.currency !== "NAD" ||
          typeof workspace !== "string" || !workspace || typeof order !== "string" || !orderPattern.test(order) ||
          !isSharedInvoice(p.invoice)) throw new PaymentRejected();
      return transact(workspace, async tx => {
        const saved = await tx.getOrder(order);
        if (!saved || saved.workspace !== workspace || saved.id !== order || saved.providerInvoice !== p.invoice ||
            saved.offer.merchant !== merchant || saved.offer.environment !== "production" ||
            saved.offer.product !== "breedlog_premium_annual" || saved.offer.provider !== "paytoday" ||
            saved.offer.contractVersion !== config.offer.contractVersion || saved.offer.amountMinor !== 79900 ||
            saved.offer.currency !== "NAD" || saved.state.status !== "creating" || saved.state.intentCipher ||
            saved.state.fmdCreateClaimed || !(Date.parse(saved.expiresAt) > now().getTime()) ||
            !(p.exp! * 1000 > now().getTime())) throw new PaymentRejected();
        await tx.updateOrderState(order, { ...saved.state, fmdCreateClaimed: true });
      });
    },
  };
}
export type FmdRelay = ReturnType<typeof fmdRelay>;
