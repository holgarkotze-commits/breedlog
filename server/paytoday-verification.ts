import { createPublicKey } from "node:crypto";
import { jwtVerify } from "jose";
import { z } from "zod";
import { PAYTODAY_HOSTS } from "./paytoday-adapter";
import type { ResponseVerification } from "./paytoday-shared";
import { PaymentRejected } from "./paytoday-types";

// Server-side trust profile. No defaults inferred from a shop key, an incoming
// token or a sample payment. The allowlist describes supported formats only.
const label = z.string().min(1).max(512).refine(s => s.trim() === s);
const path = z.array(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/)
  .refine(s => s !== "constructor" && s !== "prototype")).min(1).max(5);
const profileSchema = z.object({
  version: label, evidenceRef: label,
  issuer: label, audience: label,
  algorithm: z.enum(["RS256", "PS256", "ES256"]),
  publicKey: z.string().max(8192).regex(/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*$/),
  merchantPath: path, currencyPath: path,
}).strict();

function field(value: unknown, path: string[]) {
  for (const part of path) {
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !Object.prototype.hasOwnProperty.call(value, part)) return;
    value = (value as Record<string, unknown>)[part];
  }
  if (typeof value === "string" && value && value.trim() === value) return value;
}

export function responseVerification(env: NodeJS.ProcessEnv): ResponseVerification | undefined {
  if (env.NODE_ENV !== "production" || !env.BREEDLOG_PAYTODAY_VERIFICATION) return;
  try {
    const p = profileSchema.parse(JSON.parse(env.BREEDLOG_PAYTODAY_VERIFICATION));
    if (p.merchantPath.join(".") === p.currencyPath.join(".")) return;
    const key = createPublicKey(p.publicKey);
    if (p.algorithm === "ES256"
      ? key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1"
      : key.asymmetricKeyType !== "rsa" || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return;
    return {
      version: p.version, evidenceRef: p.evidenceRef,
      async verifyJwt(token, purpose, host) {
        try {
          if (host !== PAYTODAY_HOSTS.production) throw new PaymentRejected();
          const { payload, protectedHeader } = await jwtVerify(token, key, {
            algorithms: [p.algorithm], issuer: p.issuer, audience: p.audience,
            requiredClaims: ["exp", "iss", "aud"],
          });
          // Do not accept alternate key sources or a message from a different endpoint.
          if (["jku", "jwk", "x5u", "x5c"].some(k => k in protectedHeader)) throw new PaymentRejected();
          const data = payload.data as Record<string, unknown> | undefined;
          const kinds = {
            configuration: data?.authorization !== undefined,
            create: data?.payment_intent_token !== undefined || data?.payment_url !== undefined,
            lookup: payload.intent !== undefined || data?.intent !== undefined,
          };
          if (!kinds[purpose] || Object.values(kinds).filter(Boolean).length !== 1) throw new PaymentRejected();
          return payload;
        } catch {
          throw new PaymentRejected();
        }
      },
      context(claims) {
        const merchant = field(claims, p.merchantPath);
        const currency = field(claims, p.currencyPath);
        return merchant && currency ? { merchant, currency } : undefined;
      },
    };
  } catch {
    // Malformed trust settings disable payments without logging profile contents.
    return;
  }
}
