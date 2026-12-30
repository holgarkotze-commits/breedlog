import { PaymentRejected, PaymentUnavailable } from "./paytoday-types";
import type { AnnualOffer } from "./paytoday-types";
import { isSharedInvoice, sharedAccountContract, type ResponseVerification } from "./paytoday-shared";
import type { FmdRelay } from "./paytoday-fmd";

// Reused from Digital-Landing-Page/app.py, blob
// 497b6919764a875afec4f62ecfebd270d0eeaf37. These are OBSERVED transport
// shapes, not evidence of JWT signing, merchant identity, currency or settlement.
export const PAYTODAY_HOSTS = {
  production: "https://admin.today.com.na",
  sandbox: "https://admin.today-ww.net",
} as const;

type Purpose = "configuration" | "create" | "lookup";
type Json = Record<string, any>;

export interface VerifiedPayTodayContract {
  evidenceRef: string;
  version: string;
  // Must verify signature, algorithm, issuer/audience, expiry and environment
  // using independently provider-confirmed rules BEFORE returning any claims.
  verifyJwt(token: string, purpose: Purpose, host: string): Promise<Json>;
  // Extract from verified claims only, under a provider-confirmed mapping.
  // No inferred/default currency or merchant, and no FMD credential fallback.
  context(claims: Json): { merchant: string; currency: string } | undefined;
  // Provider-confirmed successful financial transaction details, NOT the
  // payment_token (which identifies an intent).
  finalizedTransaction(claims: Json): FinalizedTransaction | undefined;
  // Optional independently verified proof that this intent can no longer be
  // paid. A failed attempt/status alone is NOT proof of closed checkout.
  intentNonPayable?(claims: Json): boolean;
  // Pricing must be representable exactly under the selected contract.
  sharedAccount?: true;
  amountToProvider(minor: number): string | number;
  amountFromProvider(amount: unknown): number | undefined;
  allowedPaymentOrigins: readonly string[];
}

export type Contact = { firstName: string; lastName: string; email: string; phone: string };
export type FinalizedTransaction = {
  reference: string;
  status: "success";
  finalizedAt: string;
  invoice: string;
  amountMinor: number;
  merchant: string;
  currency: string;
};
export interface PayTodayProvider {
  create(invoice: string, offer: AnnualOffer, contact: Contact, returnUrl: string, workspace?: string): Promise<{ url: string; token: string }>;
  // Optional server-side operations capability: recover the ORIGINAL intent by
  // invoice using an independently verified provider contract. Never create or
  // retry a payment here. The live adapter intentionally does not implement it.
  recoverIntent?(invoice: string, offer: AnnualOffer): Promise<{ token: string }>;
  lookup(token: string, invoice?: string): Promise<{ status: string; invoice: string; amountMinor?: number; merchant?: string; currency?: string; paymentToken?: string; transaction?: FinalizedTransaction; intentNonPayable?: boolean }>;
}

export class PayTodayAdapter implements PayTodayProvider {
  constructor(
    private environment: keyof typeof PAYTODAY_HOSTS,
    private credentials: { handle: string; key: string } | { handle: string; relay: FmdRelay },
    private contract: VerifiedPayTodayContract,
    private network: typeof fetch = fetch,
  ) {
    if (!contract.evidenceRef || !contract.version || !credentials.handle ||
        ("relay" in credentials ? environment !== "production" || !contract.sharedAccount || !credentials.relay : !credentials.key)) {
      throw new PaymentUnavailable();
    }
  }

  private async request(path: string, purpose: Purpose, body?: Json, bearer?: string): Promise<Json> {
    try {
      const response = await this.network(PAYTODAY_HOSTS[this.environment] + path, {
        method: body ? "POST" : "GET",
        redirect: "error",
        headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new PaymentRejected();
      const envelope = await response.json();
      if (typeof envelope.token !== "string" || envelope.token.length > 32768) throw new PaymentRejected();
      return await this.contract.verifyJwt(envelope.token, purpose, PAYTODAY_HOSTS[this.environment]);
    } catch {
      // Never expose fetch URLs, provider response bodies, JWTs or credentials.
      throw new PaymentRejected();
    }
  }

  private async authorize(): Promise<string> {
    if ("relay" in this.credentials) throw new PaymentUnavailable();
    const claims = await this.request("/web/configuration/intent/", "configuration",
      { v: "12.12.2024", handle: this.credentials.handle, key: this.credentials.key });
    const access = claims.data?.authorization?.access_token;
    if (claims.data?.status !== "success" || typeof access !== "string" || !access) throw new PaymentRejected();
    return access;
  }

  async create(invoice: string, offer: AnnualOffer, contact: Contact, returnUrl: string, workspace?: string) {
    if (offer.environment !== this.environment || offer.merchant !== this.credentials.handle ||
        offer.contractVersion !== this.contract.version ||
        (this.contract.sharedAccount ? !isSharedInvoice(invoice) || offer.currency !== "NAD" ||
          offer.product !== "breedlog_premium_annual" : !/^BREEDLOG-[A-F0-9]{32}$/.test(invoice))) throw new PaymentRejected();
    const amount = this.contract.amountToProvider(offer.amountMinor);
    const relay = "relay" in this.credentials ? this.credentials.relay : undefined;
    const bearer = relay ? undefined : await this.authorize();
    const claims = relay ? await this.contract.verifyJwt(
      await relay.create(invoice, amount, contact, returnUrl, workspace), "create", PAYTODAY_HOSTS.production,
    ) : await this.request("/web/create/payment/intent/", "create", {
      handle: this.credentials.handle, amount,
      invoice_number: invoice, user_first_name: contact.firstName, user_last_name: contact.lastName,
      user_email: contact.email, user_phone_number: contact.phone, return_url: returnUrl,
    }, bearer);
    const url = claims.data?.payment_url;
    const token = claims.data?.payment_intent_token;
    if (typeof url !== "string" || typeof token !== "string" || !token || token.length > 4096) throw new PaymentRejected();
    let parsed: URL;
    try { parsed = new URL(url); } catch { throw new PaymentRejected(); }
    // Query strings could contain provider credentials; until their contract is
    // verified we return only approved, credential-free hosted payment URLs.
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash ||
        !this.contract.allowedPaymentOrigins.includes(parsed.origin) || url.includes(token) || (bearer && url.includes(bearer))) throw new PaymentRejected();
    return { url, token };
  }

  async lookup(token: string, invoice?: string) {
    // Observed transport includes a secret in the path. Never log this URL or
    // attach it as an error cause/diagnostic/metric label. Provider-side log
    // handling and any alternative transport must be confirmed before activation.
    const claims = "relay" in this.credentials ? await this.contract.verifyJwt(
      await this.credentials.relay.lookup(token, invoice), "lookup", PAYTODAY_HOSTS.production,
    ) : await this.request(`/web/payment/lookup/${encodeURIComponent(token)}/`, "lookup", undefined, await this.authorize());
    const intent = claims.intent ?? claims.data?.intent;
    if (!intent || typeof intent !== "object" || Array.isArray(intent) ||
        (this.contract.sharedAccount && (!isSharedInvoice(intent.invoice_number) ||
          intent.payment_token !== token ||
          !["pending", "failed", "cancelled", "success", "refunded", "reversed"].includes(intent.transaction_status)))) {
      throw new PaymentRejected();
    }
    const context = this.contract.context(claims);
    return {
      status: intent.transaction_status,
      invoice: intent.invoice_number,
      amountMinor: this.contract.amountFromProvider(intent.amount),
      merchant: context?.merchant, currency: context?.currency,
      paymentToken: intent.payment_token,
      transaction: this.contract.finalizedTransaction(claims),
      intentNonPayable: this.contract.intentNonPayable?.(claims) === true,
    };
  }
}

// The existing shop key authenticates outbound calls. It is not a JWT verification key.
// No production response verifier has been established for this account yet.
export function installedPayTodayContract(
  verification?: ResponseVerification, paymentOrigin?: string,
): VerifiedPayTodayContract | undefined {
  return verification && sharedAccountContract(verification, paymentOrigin);
}
