import { AnnualPayToday, runtimeAnnualConfig } from "./paytoday-annual";
import { PayTodayAdapter, installedPayTodayContract } from "./paytoday-adapter";
import { responseVerification } from "./paytoday-verification";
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
  function bind(settings: NodeJS.ProcessEnv) {
    const contract = installedPayTodayContract(verification, settings.PAYTODAY_PAYMENT_ORIGIN);
    const config = runtimeAnnualConfig(settings, contract);
    if (!config || !contract || !settings.PAYTODAY_KEY || services.has(config.offer.merchant)) return;
    const provider = new PayTodayAdapter(config.offer.environment,
      { handle: config.offer.merchant, key: settings.PAYTODAY_KEY }, contract, network);
    const service = new AnnualPayToday(config, transact, provider, now);
    services.set(config.offer.merchant, service);
    return service;
  }
  // Replit links account secrets under their original names. Select the pair
  // explicitly, never infer a shop or combine credentials from two sources.
  const source = env.BREEDLOG_PAYTODAY_SHOP;
  if (source !== undefined && source !== "fmd" && source !== "fmd-previous") return;
  if (source && env.PAYTODAY_ENVIRONMENT !== undefined && env.PAYTODAY_ENVIRONMENT !== "production") return;
  const linked = {
    PAYTODAY_HANDLE: env.PAYTODAY_SHOP_HANDLE,
    PAYTODAY_KEY: env.PAYTODAY_SHOP_KEY,
  };
  if (source === "fmd" && (env.PAYTODAY_HANDLE !== undefined || env.PAYTODAY_KEY !== undefined)) return;
  const current = bind(source === "fmd" ? { ...env, ...linked } : env);
  if (!current) return;

  // Cutover is manual. Keep the old shop available only for its saved invoices.
  // Never try a second shop after a timeout, unknown order or rejected lookup.
  const previous = [env.PAYTODAY_PREVIOUS_HANDLE, env.PAYTODAY_PREVIOUS_KEY, env.PAYTODAY_PREVIOUS_PAYMENT_ORIGIN];
  if (source === "fmd-previous") {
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
  return {
    checkoutEnabled,
    // Recover a browser session without putting payment data in local storage.
    pending: (workspace: string) => transact(workspace, tx => tx.unresolvedOrderId()),
    async create(...args: Parameters<AnnualPayToday["create"]>) {
      if (!checkoutEnabled) throw new PaymentUnavailable();
      if (args[2]?.productCode !== "premium_annual" || args[2].currency !== "NAD") throw new PaymentRejected();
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
