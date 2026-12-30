# BreedLog

BreedLog is an offline-capable livestock breeding and flock-management application for Meatmaster sheep farmers. The repository contains the web/PWA application, API server, shared domain contracts, automated tests, and Android/Windows wrappers.

## Quick start

Requirements: Node.js 20 or newer and npm.

```bash
npm ci
cp .env.example .env
npm run dev
```

The development server uses port `5000` by default.

## Verification

```bash
npm run check
npm test
npm run build
```

Additional platform and certification commands are listed in `package.json`.

## Repository structure

- `client/` — React/Vite frontend and PWA assets.
- `server/` — Express API, authentication, storage and AI provider adapters.
- `shared/` — shared schemas, API contracts and domain logic.
- `tests/` — unit, integration, isolation and browser certification tests.
- `android/` — Capacitor Android wrapper.
- `src-tauri/` — Tauri Windows desktop wrapper.
- `scripts/` and `script/` — executable build, certification and maintenance tooling.

Durable product requirements, architecture assessments, plans, handoffs, evidence and release records are maintained in the `holgarkotze-commits/PROJECT-ASSETS` repository under `breedlog/`. Generated output belongs in ignored local `artifacts/` or the relevant CI/release storage.

## Environment

Copy `.env.example` and provide the values needed for the mode being run. Production must use managed secrets; never commit credentials or real farm data.

### Controlled public trials

Farmer accounts use `/auth/register`, `/auth/login`, and `/auth/recovery`; existing invitation workspaces remain under `/beta`. Public registration always creates a new empty workspace. Paid plans and AI are not available to public trial accounts.

`BREEDLOG_PUBLIC_TRIAL_SIGNUP=disabled` pauses only new registrations, without preventing existing farmers from signing in. Recovery works with the one-time saved recovery code; email recovery is unavailable unless the existing SMTP configuration is supplied. Never log or persist the plaintext recovery code.

For an isolated preview, use `USE_IN_MEMORY_STORAGE=1 npm run dev` (or `npm start` after building). This mode never connects to SQL, skips startup migrations, and loses its test records on restart. Deployment still uses the normal database-backed start command; do not enable in-memory storage in a real release.

### PayToday annual candidate — NOT enabled

The candidate reuses the existing FMD transport and the shared shop invoice
convention from Videon. The server reserves a unique
`STITCHWORX-BREEDLOG-<12 uppercase hex>` reference alongside the private order
snapshot. The browser returns the separate BREEDLOG order ID. A signed-in
farmer can only reconcile the original order in their own workspace.

The shared route currently represents the N$799 annual offer in whole NAD.
The catalogue retains N$79.99 monthly and ZAR prices. Neither is payable on
this route. The server rejects mismatched price, product and currency inputs
before submitting a payment. No automatic renewal or switch date is configured.

In Settings, a signed-in farmer can review the annual price, submit contact
details and return to the original order. An unresolved order replaces the
purchase button with a status check. Export access follows verified Premium
access for the current workspace, independently of assistant availability.

Production checkout remains off. No provider trust profile ships with the app.
The server requires verified merchant and currency
context, a matching stored intent, and a finalized transaction. A decoded JWT
alone cannot unlock Premium. Never use the shop key as a response signing key.

`runtimePayments` uses server settings `PAYTODAY_HANDLE`, `PAYTODAY_KEY` and
`PAYTODAY_PAYMENT_ORIGIN` plus a separate 32-byte random encryption key in
hex as `BREEDLOG_PAYTODAY_INTENT_KEY`. The server-only JSON setting
`BREEDLOG_PAYTODAY_VERIFICATION` must match the reviewed provider contract.
It pins the SPKI PEM `publicKey`, exact `algorithm`, `issuer`, `audience`,
`merchantPath` and `currencyPath` (arrays of signed field names), `version`
and `evidenceRef`. No production values or provider algorithm are assumed.
The verifier requires signed, unexpired replies for each operation. Do not use
fixture data or infer these settings from an unverified response.

Keep `BREEDLOG_PAYTODAY_ENABLED` unset for disabled service.
With a valid profile, `reconcile` pauses new orders while preserving lookup
and cancellation. Only an explicit value of `1` admits new purchases.

### FMD service route

With `BREEDLOG_PAYTODAY_SHOP=fmd-relay`, FMD keeps the shop key. Set the
expected `PAYTODAY_HANDLE` and supply a dedicated Ed25519 PKCS#8 PEM in
`BREEDLOG_FMD_SIGNING_KEY` through the server secret store. Leave the merchant
key and linked credentials out of BREEDLOG. FMD only receives the corresponding
public key as `BREEDLOG_FMD_PUBLIC_KEY` (SPKI PEM). Install the same reviewed
PayToday verification profile at both services. BREEDLOG still needs the
approved payment origin, separate intent encryption key and prepared ledger.
Never use fixture profiles for live checkout.

FMD must run the isolated annual endpoint at
`https://fmddefensekit.com/api/breedlog/annual`. Both switches default off.
With `FMD_BREEDLOG_RELAY=1` on FMD and the BREEDLOG switch enabled, the
availability probe checks the connection without contacting PayToday.
The two servers exchange short-lived signed requests over HTTPS. FMD calls the
fixed BREEDLOG claim endpoint before creating a single N$799 intent. A lost
reply leaves the original reservation pending investigation. Do not retry an
uncertain create. BREEDLOG verifies the signed PayToday reply independently.
Keep credentials, signed requests, personal details and response bodies out of logs.

To pause sales set both switches to `reconcile`. For a dedicated shop, keep
FMD in reconciliation mode, select `fmd-relay-previous`, and supply the old
handle and origin as `PAYTODAY_PREVIOUS_HANDLE` and
`PAYTODAY_PREVIOUS_PAYMENT_ORIGIN`. Retain the signing key, response profile
and intent key. Supply the new direct shop settings separately. Never retry an
old order through the new merchant.

### Direct shop settings

For a linked FMD account on Replit, set `BREEDLOG_PAYTODAY_SHOP=fmd` and link
`PAYTODAY_SHOP_HANDLE` and `PAYTODAY_SHOP_KEY` instead of copying them into
`PAYTODAY_HANDLE` and `PAYTODAY_KEY`. Leave the latter pair unset. Link only the
two required settings. The payment origin, response profile and separate intent
key are still required. The selector alone never enables payment. At cutover
set `BREEDLOG_PAYTODAY_SHOP=fmd-previous`, keep the FMD pair linked, set
`PAYTODAY_PREVIOUS_PAYMENT_ORIGIN` to the original origin and supply the new
shop through the standard settings. Leave previous handle/key overrides unset.

For either cutover route retain the same contract and intent encryption key.
With no linked-account selector, move the previous shop settings into
`PAYTODAY_PREVIOUS_HANDLE`, `PAYTODAY_PREVIOUS_KEY` and
`PAYTODAY_PREVIOUS_PAYMENT_ORIGIN`. Old orders only query their original shop.
Keep the original shop available for late settlements, reversals and refunds.

`migrations/0001_paytoday_annual_candidate.sql` is prepared only: no startup
migration applies it. Apply/review only under separate deployment authority.
Free includes up to 30 active animals. Selling or culling an animal frees a slot and keeps its history visible.
After downgrade, the first 30 active animals in registration order remain visible alongside inactive history.
Printing and exports require Premium.
Intent tokens are encrypted at rest; only order IDs/status and approved hosted
checkout URLs may reach a client. Reconciliation uses the stored intent, never
browser-supplied payment status or tokens. Annual periods expire to Free without
deleting records; new annual access requires a fresh customer-authorized purchase.

Run `npm run test:paytoday` for fake-network/in-memory checks. SQL proof requires
the explicitly isolated `breedlog_test` certification database and
`BREEDLOG_ISOLATED_SQL_CERT=1 CI=true npm run test:paytoday-db`.
Synthetic test signing/context mappings are **not** PayToday contract evidence.

Review candidate reconciliation requires independently verified successful
financial transaction details (reference, finalized timestamp and matching order
context). `payment_token` identifies an intent, not a unique financial transaction.
Confirmation may arrive hours or days later: eligibility is based on payment
finalization inside the original intent window, never callback arrival time.
The fixed annual period starts at that verified payment time; retries cannot
extend it. Missing/ambiguous/future or mismatched evidence fails closed.
Provider-wide transaction-reference hashes are claimed atomically across products.

Each workspace may have only one unresolved annual checkout. Its reservation
commits before any provider request and is not released by a browser return,
intent deadline, crash or uncertain response. Never blindly retry intent creation.
Failed/cancelled status alone does not release the reservation: the reviewed
contract must also prove that the intent is no longer payable.
Reconciliation retains the immutable order's approved amount/price version after
catalogue changes, while enforcing the same product, merchant, currency,
environment and verified-provider-contract identity.

**Financial safety:** an apparent provider sandbox/test environment may still
charge real currency. Use injected fake-network fixtures only for this candidate;
do not make real provider calls or treat sandbox mode as financial authorization.
No live verifier or configuration is installed. Private merchant contracts,
correspondence, document links and fee details must not be copied into GitHub.

## Repository rules

Read `AGENTS.md` and `.stitchworx/project.yaml` before substantial changes. Keep runtime code, tests and code-facing configuration here. Do not add work orders, agent memory, build diaries, evidence packs or generated release output to this repository.
