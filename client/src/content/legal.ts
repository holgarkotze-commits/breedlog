export type LegalDocumentKey =
  | "privacy"
  | "terms"
  | "subscription"
  | "account-deletion";

export type LegalDocumentSection = {
  heading: string;
  body: string[];
};

export type LegalDocument = {
  key: LegalDocumentKey;
  title: string;
  subtitle: string;
  lastUpdated: string;
  sections: LegalDocumentSection[];
};

export const LEGAL_DOCUMENTS: Record<LegalDocumentKey, LegalDocument> = {
  privacy: {
    key: "privacy",
    title: "Privacy Policy",
    subtitle: "How BreedLog handles account, herd, backup, export, and support data.",
    lastUpdated: "2026-12-28",
    sections: [
      {
        heading: "What BreedLog Stores",
        body: [
          "BreedLog stores account identity, device registration records, farm profile details, animal records, parentage, mating, lambing, health, weight, performance, genetics, documents, images, export history, backup metadata, subscription state, support requests, and audit events needed to operate the service.",
          "Workspace data is scoped to the authenticated account. Each user's records are isolated and are not shared with or visible to other accounts.",
        ],
      },
      {
        heading: "Free guides and customer records",
        body: [
          "You can download the tour and manual without registering. We count online download requests by document. If you are signed in, we keep counts and the most recent request with your account so administrators can see which guides customers use. Anonymous requests add to totals only.",
          "We use existing billing records to identify current paid customers separately. Downloading a guide does not subscribe you to marketing emails.",
        ],
      },
      {
        heading: "How Data Is Used",
        body: [
          "BreedLog uses stored data to provide herd management, synchronization, exports, AI-assisted summaries, backups, support diagnostics, and account security controls.",
          "Structured logs and operational telemetry must be redacted and must not expose secrets, payment credentials, or private herd records.",
        ],
      },
      {
        heading: "Backups, Exports, and Retention",
        body: [
          "Encrypted .breedlogbackup files are account-bound. Corrupted backups and backups bound to another account are rejected before restore.",
          "Users remain responsible for storing exported backup files safely once they are downloaded outside BreedLog-controlled systems.",
        ],
      },
    ],
  },
  terms: {
    key: "terms",
    title: "Terms of Service",
    subtitle: "Core service terms for using BreedLog.",
    lastUpdated: "2026-07-13",
    sections: [
      {
        heading: "Service Scope",
        body: [
          "BreedLog provides livestock record keeping, performance reporting, exports, backups, and optional AI-assisted analysis for herd management.",
          "The product is designed to support farm operations, not to replace veterinary, legal, tax, financial, or other regulated professional advice.",
        ],
      },
      {
        heading: "User Responsibilities",
        body: [
          "Users are responsible for lawful use, accurate data entry, safe backup storage, device and account security, and independent verification of management decisions.",
          "Users must not attempt to access another account's workspace, restore another account's backup, or use administrative or test-only credentials without authorization.",
        ],
      },
      {
        heading: "Availability and Changes",
        body: [
          "BreedLog may change features, limits, and operational processes only through documented product and release governance.",
          "Locked commercial rules, workspace isolation rules, and data-protection controls are governed by backend-authoritative enforcement and release review.",
        ],
      },
    ],
  },
  subscription: {
    key: "subscription",
    title: "Subscription Terms",
    subtitle: "Free and Premium plan rules for BreedLog.",
    lastUpdated: "2027-01-02",
    sections: [
      {
        heading: "Plans and Pricing",
        body: [
          "BreedLog has exactly two plans: Free and Premium. Free includes the first 30 active animals in registration order plus inactive history, 1 active device, one manual backup in a rolling seven-day window, and retention of the latest 4 weekly automatic backups. Printing and exports require Premium. AI assistance is unavailable to public Free accounts during the current trial.",
          "Monthly payments are customer-initiated unless verified recurring debit and consent are available. Only a server-verified failed monthly renewal grants exactly 72 hours of Premium grace measured from the original paid-term due time; an unpaid renewal without verified failure does not grant grace. The server shows the exact UTC grace expiry; repeated failures do not extend it. At expiry, Free access shows the first 30 active animals in registration order and inactive history; all other records are preserved and restored on verified payment. Cancellation ends access at the paid term without grace; refunds/reversals may end it sooner. Annual expiry does not imply automatic renewal. Checkout stays unavailable until payment-provider and release acceptance. International prices beyond NAD/ZAR are not approved. Premium is priced at N$79.99 monthly or N$799 yearly (South Africa: R79.99 monthly or R799 yearly; annual saves 16.8%), with unlimited animals, up to 3 active devices, AI fair-use controls, up to 1,000 individual PDFs per month, 50 batch PDFs per month, retention of the latest 12 weekly automatic backups, and unlimited manual backups.",
        ],
      },
      {
        heading: "Billing Authority",
        body: [
          "Backend entitlement state is authoritative. Premium must not activate from client-side state alone or from an unverified checkout return.",
          "Cancellation, grace-period, failed-payment, refund, dispute, and reversal handling must be driven by signed provider webhooks and idempotent billing events.",
        ],
      },
      {
        heading: "Downgrade and Restoration",
        body: [
          "Downgrading from Premium to Free must preserve all data. The first 30 active animals in registration order and inactive history remain visible. Additional active animals are preserved and become accessible on Premium.",
          "Premium reactivation must restore the exact retained workspace without reordering visible animals or destroying records, lineage, or relationships.",
        ],
      },
    ],
  },
  "account-deletion": {
    key: "account-deletion",
    title: "Account Deletion Policy",
    subtitle: "How BreedLog handles requested deletion and the recovery window.",
    lastUpdated: "2026-07-13",
    sections: [
      {
        heading: "Deletion Request Flow",
        body: [
          "Account deletion requires authenticated intent, exact typed confirmation, and an optional export-before-deletion backup step.",
          "BreedLog places the account into a 30-day recovery window before permanent deletion is completed.",
        ],
      },
      {
        heading: "Recovery and Cancellation",
        body: [
          "A pending deletion can be cancelled during the recovery window. Cancellation must preserve workspace data and stop the permanent-delete transition.",
          "Permanent deletion must only complete after the recovery window expires and must record an audit reference for the deletion event.",
        ],
      },
      {
        heading: "What Permanent Deletion Removes",
        body: [
          "Permanent deletion is intended to remove animals, records, documents, images, exports, backups under BreedLog control, sessions, and support-linked account identifiers where legally permissible.",
          "This policy is subject to legal-retention duties and professional review before public production activation.",
        ],
      },
    ],
  },
};
