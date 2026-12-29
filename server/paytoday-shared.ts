import { randomBytes } from "node:crypto";
import type { VerifiedPayTodayContract } from "./paytoday-adapter";
import { PaymentRejected } from "./paytoday-types";

// Videon shared reference convention. The separate 128-bit workspace order id
// stays in the return URL. Both ids are reserved before contacting the provider.
export function sharedInvoice() {
  return "STITCHWORX-BREEDLOG-" + randomBytes(6).toString("hex").toUpperCase();
}
export function isSharedInvoice(value: unknown): value is string {
  return typeof value === "string" && /^STITCHWORX-BREEDLOG-[A-F0-9]{12}$/.test(value);
}

export type ResponseVerification = Pick<VerifiedPayTodayContract,
  "verifyJwt" | "context" | "version" | "evidenceRef">;

function paymentOrigin(value?: string) {
  if (!value) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.origin === value && !url.port &&
        /(^|\.)(?:today|paytoday)\.com\.na$/.test(url.hostname)) return value;
  } catch { return; }
}

// Exact conversion. No rounding of fractional prices into whole-dollar invoices.
function amountFromProvider(value: unknown) {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^[1-9]\d{0,6}(?:\.0{1,2})?$/.test(text)) return;
  return Number(text) * 100;
}

export function sharedAccountContract(
  verification: ResponseVerification, origin?: string,
): VerifiedPayTodayContract | undefined {
  const allowed = paymentOrigin(origin);
  if (!allowed || !verification.evidenceRef?.trim() || !verification.version?.trim()) return;
  const context: VerifiedPayTodayContract["context"] = claims => {
    const verified = verification.context(claims);
    if (!verified?.merchant || verified.currency !== "NAD") return;
    const intent = claims.intent ?? claims.data?.intent;
    for (const part of [claims, claims.data, intent, intent?.transaction_data]) {
      if (part?.currency !== undefined && part.currency !== verified.currency) return;
      if (part?.merchant !== undefined && part.merchant !== verified.merchant) return;
      if (part?.shop_handle !== undefined && part.shop_handle !== verified.merchant) return;
    }
    return { merchant: verified.merchant, currency: verified.currency };
  };
  return {
    sharedAccount: true,
    evidenceRef: verification.evidenceRef,
    version: "shared-nad-v1/" + verification.version,
    allowedPaymentOrigins: [allowed],
    async verifyJwt(token, purpose, host) {
      const claims = await verification.verifyJwt(token, purpose, host);
      if ((claims.success !== undefined && claims.success !== true) ||
          (claims.intent !== undefined && claims.data?.intent !== undefined)) {
        throw new PaymentRejected();
      }
      return claims;
    },
    context,
    amountToProvider(minor) {
      if (!Number.isSafeInteger(minor) || minor <= 0 || minor % 100 !== 0 ||
          amountFromProvider(minor / 100) !== minor) throw new PaymentRejected();
      return minor / 100;
    },
    amountFromProvider,
    finalizedTransaction(claims) {
      const intent = claims.intent ?? claims.data?.intent;
      const data = intent?.transaction_data;
      const ctx = context(claims);
      const amountMinor = amountFromProvider(intent?.amount);
      if (!ctx || !amountMinor || !isSharedInvoice(intent?.invoice_number) ||
          !["success", "refunded", "reversed"].includes(intent.transaction_status) ||
          data?.status !== "success" || typeof data.payment_reference !== "string" ||
          typeof data.time_stamp !== "string" ||
          (data.invoice_number !== undefined && data.invoice_number !== intent.invoice_number) ||
          (data.amount !== undefined && amountFromProvider(data.amount) !== amountMinor)) return;
      // Retain the original settlement identity on refund/reversal. The ledger
      // validates the raw timestamp, reference and entire frozen order again.
      return { reference: data.payment_reference, status: "success", finalizedAt: data.time_stamp,
        invoice: intent.invoice_number, amountMinor, ...ctx };
    },
    // The shared account has no independently verified closure signal yet.
    // An unsuccessful attempt must not release a still-payable reservation.
  };
}
