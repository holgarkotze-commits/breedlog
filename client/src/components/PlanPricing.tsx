import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, Crown, LockKeyhole, RefreshCw } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { BILLING_CURRENCIES, premiumPrice, type localizedPricing } from "@shared/commercial";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type Catalog = {
  provider: string;
  pricing: Omit<ReturnType<typeof localizedPricing>, "checkoutEnabled"> & { checkoutEnabled: boolean };
  products: { productCode: string; checkoutEnabled?: boolean; amountMinor: number; currency: string }[];
  pendingOrder?: string | null;
  annualNadAvailable?: boolean;
  fmdCheckout?: boolean;
};
type Props = {
  workspace: string;
  email?: string;
  online: boolean;
  web: boolean;
  entitlement?: { planId: string; paidUntil?: string; status: string };
};

export function PlanPricing({ workspace, email, online, web, entitlement }: Props) {
  const [currency, setCurrency] = useState("");
  const [country, setCountry] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const section = useRef<HTMLElement>(null);
  const locale = navigator.language;
  const { data, isError, isFetching, refetch } = useQuery<Catalog>({
    queryKey: ["/api/billing/catalog", workspace, locale, currency, country],
    staleTime: 0, refetchOnWindowFocus: true, enabled: online,
    queryFn: async () => {
      const params = new URLSearchParams({ locale });
      if (currency) params.set("currency", currency);
      if (country) params.set("billingCountry", country);
      return (await apiRequest("GET", "/api/billing/catalog?" + params)).json();
    },
  });
  const price = data?.pricing;
  const pending = data?.pendingOrder;
  const premium = entitlement?.planId === "premium";
  const annual = data?.products.find(product => product.productCode === "premium_annual");
  const canBuy = web && !!email && !!entitlement && !premium && online && !isError && !pending &&
    data?.provider === "paytoday" && price?.checkoutEnabled && annual?.checkoutEnabled &&
    annual.currency === "NAD" && price.currency === "NAD" && annual.amountMinor === price.annualMinor &&
    annual.amountMinor === premiumPrice("NAD", "annual");
  const money = (minor: number) => (price?.currency === "NAD" ? "N$" : "R") +
    new Intl.NumberFormat(locale, { minimumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
  const shownPrice = price?.annualMinor ? money(price.annualMinor) : "";

  useEffect(() => {
    if (location.hash === "#premium" && data) section.current?.scrollIntoView({ block: "center" });
  }, [!!data]);
  useEffect(() => {
    const refresh = (event: PageTransitionEvent) => {
      if (event.persisted) {
        lock.current = false;
        setBusy(false);
        setOpen(false);
        void refetch();
        void queryClient.invalidateQueries({ queryKey: ["/api/entitlements/me"] });
      }
    };
    window.addEventListener("pageshow", refresh);
    return () => window.removeEventListener("pageshow", refresh);
  }, [refetch]);

  async function updatePayment(contact?: Record<string, string>) {
    if (lock.current || !navigator.onLine || (contact ? !canBuy : !pending)) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = contact
        ? await apiRequest("POST", "/api/billing/checkout-session", {
            provider: "paytoday", productCode: "premium_annual", currency: "NAD", contact,
          })
        : await apiRequest("POST", "/api/billing/paytoday/reconcile", { order: pending });
      const result = await response.json();
      if (contact && result.status === "pending" && typeof result.checkoutUrl === "string") {
        const url = new URL(result.checkoutUrl);
        if (url.protocol !== "https:" || !/(^|\.)(today|paytoday)\.com\.na$/.test(url.hostname) ||
            url.username || url.password || url.port || url.search || url.hash) throw new Error("Invalid payment link");
        setOpen(false);
        window.location.assign(url.href);
        return;
      }
      if (result.status === "recovery_required" || result.status === "rejected") {
        setMessage("Payment needs review. Contact support before trying again.");
      } else if (result.status === "pending") {
        setMessage("PayToday has not confirmed this payment yet. Check again shortly.");
      } else if (result.status !== "paid") {
        setMessage("No active payment was confirmed for this order.");
      }
    } catch {
      setMessage("We could not confirm the payment. Check its status or contact support before paying again.");
    } finally {
      setOpen(false);
      // Offline refetches can remain paused until the next connection.
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["/api/billing/catalog", workspace] }),
        queryClient.invalidateQueries({ queryKey: ["/api/entitlements/me"] }),
        queryClient.invalidateQueries({ queryKey: ["/api/animals"] }),
      ]);
      setBusy(false);
      lock.current = false;
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(Array.from(new FormData(event.currentTarget), ([k, v]) => [k, String(v).trim()]));
    if (!fields.firstName || !fields.lastName || !fields.email || fields.phone.length < 3) {
      setMessage("Please complete all four contact fields.");
      return;
    }
    void updatePayment(fields);
  }

  return <section ref={section} id="premium" aria-label="Free and Premium pricing" className="scroll-mt-24">
    <Card className="rugged-card overflow-hidden">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          {premium ? <CheckCircle2 className="size-5 text-primary" /> : <Crown className="size-5 text-primary" />}
          {premium ? "Premium is active" : "BREEDLOG Premium"}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>Keep your entire flock in one place. Track unlimited active animals, use up to three devices and print or export your records.</p>
        {premium ? <p role="status" className="font-semibold">
          {entitlement?.paidUntil ? "Paid until " + new Date(entitlement.paidUntil).toLocaleDateString(locale,
            { day: "numeric", month: "long", year: "numeric" }) : "Your plan is active."}
        </p> : pending ? <div className="space-y-3 rounded-xl border bg-secondary p-4" role="status">
          <p className="font-semibold">Payment awaiting confirmation</p>
          <p>We saved your order. Check it here before making another payment.</p>
          <Button disabled={busy || !online} onClick={() => void updatePayment()}>
            <RefreshCw className={busy ? "animate-spin" : ""} />Check payment status
          </Button>
        </div> : <>
          {price?.priceApproved && price.monthlyMinor && price.annualMinor ?
            <div className="space-y-3 rounded-xl border bg-secondary p-4" data-testid="approved-premium-prices">
              <p><strong className="text-2xl font-bold">{shownPrice}</strong> / year</p>
              <p>One payment for 12 months. No automatic renewal.</p>
              {canBuy && <Button disabled={busy || isFetching} className="w-full" onClick={() => { setMessage(""); setOpen(true); }}>
                Upgrade to Premium <ArrowRight />
              </Button>}
              <p className="text-xs text-muted-foreground">{money(price.monthlyMinor)} monthly · Coming soon</p>
            </div> : <p>{isError ? "Prices could not be loaded." : price ? "Pricing is unavailable in " + price.currency + "." : online && "Loading prices…"}</p>}
          {data?.annualNadAvailable && price?.currency !== "NAD" && web && email &&
            <Button variant="outline" className="w-full" onClick={() => setCurrency("NAD")}>View annual price in NAD</Button>}
          {online && data && !canBuy && <p className="text-muted-foreground">
            {!data.annualNadAvailable ? "Checkout is currently unavailable. You can keep using Free." :
              !email || !web ? "Use your farmer account on the BREEDLOG website to upgrade." :
              price?.currency !== "NAD" ? "Annual checkout is available in Namibian dollars only." : "Checking your plan…"}
          </p>}
          <details>
            <summary className="cursor-pointer font-medium">Country and currency{price ? " · " + price.currency : ""}</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1">Billing country
                <select className="h-10 rounded-md border bg-background px-2" value={country} onChange={e => { setCountry(e.target.value); setCurrency(""); }}>
                  <option value="">Automatic</option><option value="NA">Namibia</option><option value="ZA">South Africa</option>
                  <option value="US">United States</option><option value="GB">United Kingdom</option><option value="DE">Euro area</option>
                </select>
              </label>
              <label className="grid gap-1">Display currency
                <select className="h-10 rounded-md border bg-background px-2" value={currency} onChange={e => setCurrency(e.target.value)}>
                  <option value="">Automatic</option>{BILLING_CURRENCIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </label>
            </div>
          </details>
        </>}
        {!online && <p role="status">Reconnect to check your plan or make a payment.</p>}
        {!open && message && <p role="status">{message}</p>}
        {(message || pending) && <p className="break-words text-sm">Payment help · support@stitchworx.net</p>}
      </CardContent>
    </Card>
    <Dialog open={open} onOpenChange={next => { if (!busy) setOpen(next); }}>
      <DialogContent className="max-h-[92dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto rounded-xl">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2"><Crown className="size-5 text-primary" />Annual Premium</DialogTitle>
          <DialogDescription>{shownPrice} for one year. No automatic renewal.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm">First name<Input name="firstName" autoComplete="given-name" maxLength={100} required /></label>
            <label className="space-y-1 text-sm">Last name<Input name="lastName" autoComplete="family-name" maxLength={100} required /></label>
          </div>
          <label className="block space-y-1 text-sm">Email<Input defaultValue={email} type="email" name="email" autoComplete="email" maxLength={254} required /></label>
          <label className="block space-y-1 text-sm">Mobile number<Input name="phone" type="tel" autoComplete="tel" minLength={3} maxLength={40} required /></label>
          {data?.fmdCheckout && <p className="text-sm">
            You’re buying BREEDLOG Premium through FMD Biosecurity’s PayToday account.
            FMD Biosecurity forwards your contact details to PayToday for this purchase.
          </p>}
          <p className="text-sm text-muted-foreground">PayToday uses these details for your payment. Review the amount on the next screen.</p>
          {message && <p role="alert" className="text-sm">{message}</p>}
          {!online && <p role="status">Reconnect to continue.</p>}
          <Button className="w-full" type="submit" disabled={!canBuy || busy}>
            <LockKeyhole />{busy ? "Opening PayToday…" : "Continue to PayToday"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  </section>;
}
