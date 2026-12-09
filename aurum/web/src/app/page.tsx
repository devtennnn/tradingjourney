import { AccountCard } from "@/components/account";
import { MtfCard } from "@/components/analysis";
import { MarketCard } from "@/components/market";
import { Planned, SectionHeader } from "@/components/planned";
import { SystemCard } from "@/components/system";
import { SECTIONS } from "@/lib/nav";

export default function Dashboard() {
  return (
    <div className="space-y-5">
      <SectionHeader s={SECTIONS[0]} intro="dashIntro" />
      <MarketCard />
      <MtfCard />
      <div className="grid gap-5 md:grid-cols-2"><AccountCard /><SystemCard /></div>
      <Planned s={SECTIONS[0]} />
    </div>
  );
}
