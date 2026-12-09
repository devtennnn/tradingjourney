import { AccountCard } from "@/components/account";
import { Planned } from "@/components/planned";
import { SystemCard } from "@/components/system";
import { Card, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SECTIONS } from "@/lib/nav";

export default function Dashboard() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">Dashboard</h1>
        <p className="mt-1 text-sm text-secondary">Gold (XAUUSD) analysis and decision support: BUY, SELL, WAIT or DATA_UNAVAILABLE, with the evidence behind it.</p>
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>XAUUSD</CardTitle>
          <p className="mt-1 text-sm text-secondary">Live price, market status and data freshness arrive with the market data service (Phase 2). No price is shown until it comes from a verified feed.</p>
        </div>
        <Badge tone="warn">DATA_UNAVAILABLE</Badge>
      </Card>
      <div className="grid gap-5 md:grid-cols-2"><AccountCard /><SystemCard /></div>
      <Planned s={SECTIONS[0]} />
    </div>
  );
}
