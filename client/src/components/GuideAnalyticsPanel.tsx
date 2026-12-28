import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { GuideAnalytics } from "@shared/guides";

const endpoint = "/api/admin/guide-analytics";
const date = (value: string) => new Date(value).toLocaleDateString("en-ZA", { dateStyle: "medium" });

export function GuideAnalyticsPanel({ request }: { request: (method: string, url: string) => Promise<Response> }) {
  const [group, setGroup] = useState<"free" | "paid">("free");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const { data, isError, isFetching, refetch } = useQuery<GuideAnalytics>({
    queryKey: [endpoint],
    queryFn: async () => (await request("GET", endpoint)).json(),
    gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  const rows = (data?.[group] ?? []).filter(row => row.email.toLowerCase().includes(filter.trim().toLowerCase()));
  const last = Math.max(0, Math.ceil(rows.length / 10) - 1);
  const current = Math.min(last, page);
  return <Card data-testid="guide-analytics">
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
      <CardTitle>Downloads and customers</CardTitle>
      <Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetch()}>
        <RefreshCw size={15} className={isFetching ? "animate-spin" : ""} /> Refresh
      </Button>
    </CardHeader>
    <CardContent className="space-y-4">
      {isError ? <p role="alert">Could not load download statistics. Please refresh.</p> : !data ? <p>Loading…</p> : <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {([["Tour requests", data.totals.tour], ["Manual requests", data.totals.manual],
             ["Guest requests", data.anonymous.tour + data.anonymous.manual], ["Paid customers", data.paid.length]] as const)
            .map(([label, count]) => <div key={label} className="rounded-lg bg-muted p-3">
              <div className="text-xs text-muted-foreground">{label}</div>
              <div className="text-2xl font-bold tabular-nums">{count.toLocaleString()}</div>
            </div>)}
        </div>
        <p className="text-sm text-muted-foreground">Online requests include guests ({data.anonymous.tour} tour, {data.anonymous.manual} manual). Offline saves and automatic app downloads are excluded.</p>
        <div className="flex flex-wrap items-center gap-2">
          {(["free","paid"] as const).map(key =>
            <Button key={key} size="sm" aria-pressed={group === key} variant={group === key ? "default" : "outline"}
              onClick={() => { setGroup(key); setPage(0); setFilter(""); }}>
              {key === "free" ? "Free downloads" : "Paid customers"} ({data[key].length})
            </Button>)}
          <Input className="md:ml-auto md:w-60" type="search" placeholder="Find an email" aria-label="Find an email" value={filter}
            onChange={e => { setFilter(e.target.value); setPage(0); }} />
        </div>
        <p className="text-xs text-muted-foreground">{group === "free"
          ? "Signed-in customers who requested a guide and have no current paid subscription."
          : "Current PayToday customers, including verified grace periods. Test and complimentary access are excluded."}</p>
        {rows.length === 0 ? <p className="text-sm">{filter ? "No matching email." : group === "paid" ? "No current paid customers." : "No signed-in free downloads yet."}</p> :
          <div className="divide-y">
            {rows.slice(current*10, current*10+10).map(row =>
              <div key={row.email} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0"><div className="break-all font-medium">{row.email}</div>
                  {row.membership && <span className="text-muted-foreground">{row.membership.period === "annual" ? "Annual" : "Monthly"} · {row.membership.status === "active" ? "Paid through" : "Grace until"} {date(row.membership.until)}</span>}
                </div>
                <div className="text-xs text-muted-foreground">Tour {row.tour} · Manual {row.manual} · {row.lastDownload ? "Last request " + date(row.lastDownload) : "No requests"}</div>
              </div>)}
          </div>}
        {last > 0 && <div className="flex items-center justify-between gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current-1)}>Previous</Button>
          {current+1} / {last+1}
          <Button size="sm" variant="outline" disabled={current === last} onClick={() => setPage(current+1)}>Next</Button>
        </div>}
      </>}
    </CardContent>
  </Card>;
}
