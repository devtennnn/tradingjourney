"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, getTimeframe, type Level, type Sweep } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Disclaimer, TFS, useUtc } from "./analysis";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

const n2 = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(2));
const stTone = (s: string) => (s === "untouched" || s === "confirmed" ? "ok" : s === "failed" || s === "swept" || s === "broken" ? "bad" : "warn") as "ok" | "bad" | "warn";

function LevelRows({ rows, price }: { rows: Level[]; price: number | undefined }) {
  const t = useT();
  if (!rows.length) return <p className="py-2 text-xs text-secondary">{t("none")}</p>;
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-secondary"><tr className="border-b border-line">
        <th className="py-1.5 pr-2 font-medium">{t("level")}</th><th className="pr-2 text-right font-medium">{t("price")}</th>
        <th className="pr-2 text-right font-medium">{t("distance")}</th><th className="text-right font-medium">{t("status")}</th></tr></thead>
      <tbody>{rows.map((l, i) => (
        <tr key={l.name + l.price + i} className="border-b border-line/60">
          <td className="py-1.5 pr-2 text-white">{l.name}</td>
          <td className="pr-2 text-right tabular-nums text-white">{n2(l.price)}</td>
          <td className="pr-2 text-right tabular-nums text-secondary">{price == null ? "–" : (l.price - price >= 0 ? "+" : "") + (l.price - price).toFixed(2)}</td>
          <td className="text-right"><Badge tone={stTone(l.status)}>{l.status === "forming" ? t("forming") : l.status}</Badge></td>
        </tr>))}</tbody>
    </table>
  );
}

function SweepRows({ rows }: { rows: Sweep[] }) {
  const t = useT();
  const utc = useUtc();
  if (!rows.length) return <p className="py-2 text-xs text-secondary">{t("none")}</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full min-w-[330px] text-left text-xs">
      <thead className="text-secondary"><tr className="border-b border-line">
        <th className="py-1.5 pr-2 font-medium">{t("when")}</th><th className="pr-2 font-medium">{t("level")}</th>
        <th className="pr-2 text-right font-medium">{t("price")}</th><th className="text-right font-medium">{t("status")}</th></tr></thead>
      <tbody>{rows.map((s, i) => (
        <tr key={s.sweep_time + s.level.name + i} className="border-b border-line/60 align-top">
          <td className="py-1.5 pr-2 tabular-nums text-secondary">{utc(s.sweep_time)}</td>
          <td className="pr-2 text-white">{s.level.name} <span className={s.level.side === "BSL" ? "text-bull" : "text-bear"}>{s.level.side}</span></td>
          <td className="pr-2 text-right tabular-nums text-white">{n2(s.level.price)}<span className="block text-[10px] text-secondary">→ {n2(s.sweep_extreme)}</span></td>
          <td className="text-right"><Badge tone={stTone(s.status)}>{s.status}</Badge></td>
        </tr>))}</tbody>
    </table></div>
  );
}

export function LiquidityScanner() {
  const t = useT();
  const { session } = useSession();
  const [tf, setTf] = useState<string>("M15");
  const q = useQuery({ queryKey: ["tf-liq", tf, session?.user.id], queryFn: () => getTimeframe(tf, 0), enabled: !!session, refetchInterval: 60_000 });
  const d = q.data?.detail;
  const px = d?.last_price;
  // Buy-side = liquidity resting above highs (BSL), sell-side = below lows (SSL); nearest first
  const above = (xs: Level[]) => xs.filter((l) => l.side === "BSL").sort((a, b) => a.price - b.price);
  const below = (xs: Level[]) => xs.filter((l) => l.side === "SSL").sort((a, b) => b.price - a.price);
  const refs = d?.liquidity.reference_levels ?? [];
  const swings = (d?.liquidity.swing_levels ?? []).filter((l, i, all) =>   // one row per side and price; external wins
    !all.some((o, j) => j !== i && o.side === l.side && o.price === l.price && (o.scope === "external" ? l.scope !== "external" : j < i && l.scope !== "external")));
  const eq: Level[] = d ? [...d.liquidity.equal_highs, ...d.liquidity.equal_lows].map((e) => ({ name: e.type === "EQH" ? "Equal highs" : "Equal lows",
    side: e.side, price: e.price, status: e.status, created_at: e.created_at })) : [];

  return (
    <div className="space-y-4">
      <Disclaimer status={q.data?.data_status} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1" role="tablist">
          {TFS.map((x) => (
            <button key={x} role="tab" aria-selected={tf === x} onClick={() => setTf(x)}
              className={"rounded-lg px-2.5 py-1 text-xs font-semibold " + (tf === x ? "bg-primary text-bg" : "bg-white/5 text-secondary hover:text-white")}>{x}</button>))}
        </div>
        {d && <span className="text-xs text-secondary">{t("price")} <b className="tabular-nums text-white">{n2(px)}</b> · {t("lastClose", { tf })}</span>}
      </div>
      {q.isLoading && <Card><p className="text-sm text-secondary">{t("loading")}</p></Card>}
      {q.error && <Card><p className="text-sm text-warn">{(q.error as ApiError).message}</p></Card>}
      {d && (<>
        <div className="grid gap-4 md:grid-cols-2">
          <Card><CardTitle className="text-bull">{t("buySide")}</CardTitle>
            <h3 className="mt-3 text-xs font-semibold text-secondary">{t("refLevels")}</h3><LevelRows rows={above(refs)} price={px} />
            <h3 className="mt-3 text-xs font-semibold text-secondary">{t("equalHL")}</h3><LevelRows rows={above(eq).slice(0, 6)} price={px} />
            <h3 className="mt-3 text-xs font-semibold text-secondary">{t("swingLevels")}</h3><LevelRows rows={above(swings).slice(0, 8)} price={px} />
          </Card>
          <Card><CardTitle className="text-bear">{t("sellSide")}</CardTitle>
            <h3 className="mt-3 text-xs font-semibold text-secondary">{t("refLevels")}</h3><LevelRows rows={below(refs)} price={px} />
            <h3 className="mt-3 text-xs font-semibold text-secondary">{t("equalHL")}</h3><LevelRows rows={below(eq).slice(0, 6)} price={px} />
            <h3 className="mt-3 text-xs font-semibold text-secondary">{t("swingLevels")}</h3><LevelRows rows={below(swings).slice(0, 8)} price={px} />
          </Card>
        </div>
        <Card><CardTitle>{t("sweeps")}</CardTitle><p className="mt-1 text-[11px] text-secondary">{t("sweepNote")}</p>
          <div className="mt-2"><SweepRows rows={d.sweeps.slice(0, 10)} /></div></Card>
      </>)}
    </div>
  );
}
