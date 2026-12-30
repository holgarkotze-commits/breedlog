import { AnnualPayToday, runtimeAnnualConfig } from "./paytoday-annual";
import { PayTodayAdapter, installedPayTodayContract } from "./paytoday-adapter";
import { responseVerification } from "./paytoday-verification";
import { fmdRelay, type FmdRelay } from "./paytoday-fmd";
import type { ResponseVerification } from "./paytoday-shared";
import { PaymentRejected, PaymentUnavailable, type PaymentTransact } from "./paytoday-types";

// Without an explicit trusted public-key profile, checkout stays unavailable.
export function runtimePayments(
  transact: PaymentTransact,
  env: NodeJS.ProcessEnv = process.env,
  verification: ResponseVerification | undefined = responseVerification(env),
  network: typeof fetch = fetch,
  now: () => Date = () => new Date(),
) {
  if (!verification) return;
  const checkoutEnabled = env.BREEDLOG_PAYTODAY_ENABLED === "1";
  const services = new Map<string, AnnualPayToday>();
  let activeRelay: FmdRelay | undefined;
  function bind(settings: NodeJS.ProcessEnv, viaFmd = false, previousShop = false) {
    const contract = installedPayTodayContract(verification, settings.PAYTODAY_PAYMENT_ORIGIN);
    const config = runtimeAnnualConfig(settings, contract, viaFmd ? "fmd-relay" : "direct");
    if (!config || !contract || services.has(config.offer.merchant)) return;
    let provider: PayTodayAdapter;
    if (viaFmd) {
      try {
        const relay = fmdRelay(config, settings.BREEDLOG_FMD_SIGNING_KEY!, transact, network, now,
          checkoutEnabled && !previousShop);
        if (!previousShop) activeRelay = relay;
        provider = new PayTodayAdapter("production", { handle: config.offer.merchant, relay }, contract, network);
      } catch { return; }
    } else {
      if (!settings.PAYTODAY_KEY) return;
      provider = new PayTodayAdapter(config.offer.environment,
        { handle: config.offer.merchant, key: settings.PAYTODAY_KEY }, contract, network);
    }
    const service = new AnnualPayToday(config, transact, provider, now);
    services.set(config.offer.merchant, service);
    return service;
  }
  // Replit links account secrets under their original names. Select the pair
  // explicitly, never infer a shop or combine credentials from two sources.
  const source = env.BREEDLOG_PAYTODAY_SHOP;
  const relay = source === "fmd-relay" || source === "fmd-relay-previous";
  if (source !== undefined && source !== "fmd" && source !== "fmd-previous" && !relay) return;
  if (relay && (env.PAYTODAY_SHOP_KEY !== undefined || env.PAYTODAY_SHOP_HANDLE !== undefined ||
      env.PAYTODAY_PRIVATE_KEY !== undefined || env.PAYTODAY_PREVIOUS_KEY !== undefined)) return;
  if (!relay && env.BREEDLOG_FMD_SIGNING_KEY !== undefined) return;
  if (source && env.PAYTODAY_ENVIRONMENT !== undefined && env.PAYTODAY_ENVIRONMENT !== "production") return;
  const linked = {
    PAYTODAY_HANDLE: env.PAYTODAY_SHOP_HANDLE,
    PAYTODAY_KEY: env.PAYTODAY_SHOP_KEY,
  };
  if (source === "fmd" && (env.PAYTODAY_HANDLE !== undefined || env.PAYTODAY_KEY !== undefined)) return;
  const current = bind(source === "fmd" ? { ...env, ...linked } : env, source === "fmd-relay");
  if (!current) return;

  // Cutover is manual. Keep the old shop available only for its saved invoices.
  // Never try a second shop after a timeout, unknown order or rejected lookup.
  const previous = [env.PAYTODAY_PREVIOUS_HANDLE, env.PAYTODAY_PREVIOUS_KEY, env.PAYTODAY_PREVIOUS_PAYMENT_ORIGIN];
  if (source === "fmd-relay-previous") {
    if (!bind({ ...env, PAYTODAY_HANDLE: previous[0], PAYTODAY_KEY: undefined,
      PAYTODAY_PAYMENT_ORIGIN: previous[2] }, true, true)) return;
  } else if (source === "fmd-previous") {
    if (previous[0] !== undefined || previous[1] !== undefined ||
        !bind({ ...env, ...linked, PAYTODAY_PAYMENT_ORIGIN: previous[2] })) return;
  } else if (previous.some(value => value !== undefined) && !bind({ ...env,
    PAYTODAY_HANDLE: previous[0], PAYTODAY_KEY: previous[1], PAYTODAY_PAYMENT_ORIGIN: previous[2],
  })) return;

  async function original(workspace: string, id: string) {
    const order = await transact(workspace, tx => tx.getOrder(id));
    if (!order || order.workspace !== workspace || order.id !== id) throw new PaymentRejected();
    const service = services.get(order.offer.merchant);
    if (!service) throw new PaymentUnavailable();
    // AnnualPayToday independently rechecks the immutable snapshot and locks
    // the ledger again before settling. No network I/O inside the transaction.
    return service;
  }
  let probe: Promise<boolean> | undefined;
  let retryAfter = 0;
  function available() {
    if (!checkoutEnabled || !activeRelay) return Promise.resolve(checkoutEnabled);
    if (!probe || Date.now() >= retryAfter) {
      retryAfter = Date.now() + 30_000;
      probe = activeRelay.ready().then(() => true, () => false);
    }
    return probe;
  }
  return {
    checkoutEnabled, available,
    fmdCheckout: source === "fmd" || source === "fmd-relay",
    claimFmdCreate: checkoutEnabled ? activeRelay?.claim : undefined,
    // Recover a browser session without putting payment data in local storage.
    pending: (workspace: string) => transact(workspace, tx => tx.unresolvedOrderId()),
    async create(...args: Parameters<AnnualPayToday["create"]>) {
      if (!checkoutEnabled) throw new PaymentUnavailable();
      if (args[2]?.productCode !== "premium_annual" || args[2].currency !== "NAD") throw new PaymentRejected();
      if (activeRelay) await activeRelay.ready();
      return current.create(...args);
    },
    async reconcile(workspace: string, id: string) {
      return (await original(workspace, id)).reconcile(workspace, id);
    },
    async recoverIntent(workspace: string, id: string) {
      return (await original(workspace, id)).recoverIntent(workspace, id);
    },
    cancel: current.cancel.bind(current),
  };
}
