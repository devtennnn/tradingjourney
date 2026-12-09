import { notFound } from "next/navigation";
import { MarketAnalysis, SignInGate } from "@/components/analysis";
import { LiquidityScanner } from "@/components/liquidity";
import { Planned, SectionHeader } from "@/components/planned";
import { SECTIONS, sectionBySlug } from "@/lib/nav";

export const dynamicParams = false;
export function generateStaticParams() {
  return SECTIONS.filter((s) => s.slug && s.slug !== "settings").map((s) => ({ section: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const s = sectionBySlug((await params).section);
  return { title: s ? `${s.label} · AURUM ENGINE` : "AURUM ENGINE" };
}

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const s = sectionBySlug((await params).section);
  if (!s) notFound();
  return (
    <div className="space-y-5">
      <SectionHeader s={s} />
      {s.slug === "analysis" && <SignInGate><MarketAnalysis /></SignInGate>}
      {s.slug === "liquidity" && <SignInGate><LiquidityScanner /></SignInGate>}
      <Planned s={s} />
    </div>
  );
}
