"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, getMtf, getTimeframe, type Break, type MtfResponse, type TfSummary, type Trend } from "@/lib/api";
import { useLang, useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import type { Layers } from "./chart";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

const AnalysisChart = dynamic(() => import("./chart").then((m) => m.AnalysisChart), { ssr: false,
  loading: () => <div className="h-[360px] sm:h-[460px]" /> });

export const TFS = ["D1", "H4", "H1", "M15", "M5"] as const;
const n2 = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(2));
export const trendTone = (t?: string) => (t === "BULLISH" ? "ok" : t === "BEARISH" ? "bad" : "muted") as "ok" | "bad" | "muted";
const statusTone = (s: string) => (s === "VALID" ? "ok" : s === "INSUFFICIENT" ? "bad" : "warn") as "ok" | "bad" | "warn";

export function useUtc() {
  const lang = useLang((s) => s.lang);
  return (ts: number) => new Date(ts * 1000).toLocaleString(lang === "km" ? "km-KH" : "en-GB",
    { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", timeZone: "UTC" }) + " UTC";
}

export function SignInGate({ children }: { children: React.ReactNode }) {
  const t = useT();
  const { session, ready, configured } = useSession();
  if (!configured || (ready && !session))
    return <Card><p className="text-sm text-secondary">{t("signInAnalysis")} {configured && <Link className="font-semibold text-primary" href="/login">{t("signIn")}</Link>}</p></Card>;
  if (!session) return <Card><p className="text-sm text-secondary">{t("checking")}</p></Card>;
  return <>{children}</>;
}

export function Disclaimer({ status }: { status?: string }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warn/30 bg-warn/5 px-3 py-2 text-xs text-warn">
      {status && <Badge tone={statusTone(status)}>{t("dataStatus")}: {status}</Badge>}
      <span>{t("analysisOnly")}</span>
    </div>
  );
}

function breakText(b: Break | null | undefined, utc: (n: number) => string, none: string) {
  if (!b) return <span className="text-secondary">{none}</span>;
  return (
    <span className={b.direction === "bullish" ? "text-bull" : "text-bear"}>
      {b.kind === "CHOCH" ? "CHoCH" : b.kind} {b.direction === "bullish" ? "↑" : "↓"} {n2(b.level)}
      <span className="block text-[10px] text-secondary">{b.scope} · {utc(b.confirmed_at)}</span>
    </span>
  );
}

export function MtfTable({ d }: { d: MtfResponse }) {
  const t = useT();
  const utc = useUtc();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[330px] text-left text-xs">
        <thead className="text-secondary">
          <tr className="border-b border-line">
            <th className="py-1.5 pr-2 font-medium">{t("tf")}</th><th className="pr-2 font-medium">{t("trend")}</th>
            <th className="hidden pr-2 font-medium sm:table-cell">{t("regime")}</th><th className="pr-2 font-medium">{t("lastBreak")}</th>
            <th className="hidden font-medium md:table-cell">{t("pdZone")}</th>
          </tr>
        </thead>
        <tbody>
          {TFS.map((tf) => {
            const s: TfSummary | undefined = d.timeframes[tf];
            if (!s || s.status !== "OK")
              return (<tr key={tf} className="border-b border-line/60"><td className="py-1.5 pr-2 font-semibold text-white">{tf}</td>
                <td colSpan={4} className="text-secondary">{t("missingTf")}{s?.reason ? ` · ${s.reason}` : ""}</td></tr>);
            return (
              <tr key={tf} className="border-b border-line/60 align-top">
                <td className="py-1.5 pr-2 font-semibold text-white">{tf}</td>
                <td className="pr-2"><Badge tone={trendTone(s.trend?.external)}>{s.trend?.external}</Badge>
                  <span className="mt-0.5 block text-[10px] text-secondary">{t("internal")}: {s.trend?.internal}</span></td>
                <td className="hidden pr-2 text-secondary sm:table-cell">{s.regime?.regime.replace("_", " ")}
                  <span className="block text-[10px]">{t("volatility")}: {s.regime?.volatility}</span></td>
                <td className="pr-2">{breakText(s.last_break, utc, t("noBreak"))}</td>
                <td className="hidden text-secondary md:table-cell">{s.premium_discount?.available ? `${s.premium_discount.zone?.replace("_", " ")} · ${s.premium_discount.position_pct}%` : "–"}</td>
              </tr>);
          })}
        </tbody>
      </table>
    </div>
  );
}

export function MtfCard() {
  const t = useT();
  const { session } = useSession();
  const q = useQuery({ queryKey: ["mtf", session?.user.id], queryFn: getMtf, enabled: !!session, refetchInterval: 60_000 });
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t("mtfTitle")}</CardTitle>
        {q.data && <div className="flex flex-wrap gap-1.5"><Badge tone={statusTone(q.data.data_status)}>{q.data.data_status}</Badge>
          <Badge>{t("alignment")}: {q.data.mtf.alignment}</Badge></div>}
      </div>
      {!session && <p className="mt-3 text-sm text-secondary">{t("signInAnalysis")}</p>}
      {q.isLoading && <p className="mt-3 text-sm text-secondary">{t("loading")}</p>}
      {q.error && <p className="mt-3 text-sm text-warn">{(q.error as ApiError).message}</p>}
      {q.data && (<>
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-secondary">
          <span>{t("htfBias")}: <b className="text-white">{q.data.mtf.htf_bias}</b></span>
          <span>{t("ltfBias")}: <b className="text-white">{q.data.mtf.ltf_bias}</b></span>
        </div>
        <div className="mt-3"><MtfTable d={q.data} /></div>
        <p className="mt-3 text-[11px] text-secondary">{t("analysisOnly")}</p>
      </>)}
    </Card>
  );
}

const LAYER_KEYS: [keyof Layers, "ema" | "fvg" | "ob" | "breakers" | "liqLevels" | "structure"][] =
  [["ema", "ema"], ["structure", "structure"], ["fvg", "fvg"], ["ob", "ob"], ["breakers", "breakers"], ["liquidity", "liqLevels"]];

export function MarketAnalysis() {
  const t = useT();
  const utc = useUtc();
  const { session } = useSession();
  const [tf, setTf] = useState<string>("H1");
  const [layers, setLayers] = useState<Layers>({ ema: true, fvg: true, ob: true, breakers: false, liquidity: true, structure: true });
  const q = useQuery({ queryKey: ["tf", tf, session?.user.id], queryFn: () => getTimeframe(tf, 300), enabled: !!session, refetchInterval: 60_000 });
  const mtf = useQuery({ queryKey: ["mtf", session?.user.id], queryFn: getMtf, enabled: !!session, refetchInterval: 60_000 });
  const d = q.data?.detail;
  const ind = d?.indicators;
  const pd = d?.premium_discount;

  return (
    <div className="space-y-4">
      <Disclaimer status={q.data?.data_status ?? mtf.data?.data_status} />
      <Card className="p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1" role="tablist">
            {TFS.map((x) => (
              <button key={x} role="tab" aria-selected={tf === x} onClick={() => setTf(x)}
                className={"rounded-lg px-2.5 py-1 text-xs font-semibold " + (tf === x ? "bg-primary text-bg" : "bg-white/5 text-secondary hover:text-white")}>{x}</button>))}
          </div>
          <div className="flex flex-wrap gap-1" aria-label={t("layers")}>
            {LAYER_KEYS.map(([k, label]) => (
              <button key={k} aria-pressed={layers[k]} onClick={() => setLayers({ ...layers, [k]: !layers[k] })}
                className={"rounded-full border px-2 py-0.5 text-[11px] " + (layers[k] ? "border-primary/60 text-primary" : "border-line text-secondary")}>{t(label)}</button>))}
          </div>
        </div>
        <div className="mt-3">
          {q.isLoading && <div className="flex h-[360px] items-center justify-center text-sm text-secondary sm:h-[460px]">{t("loading")}</div>}
          {q.error && <div className="flex h-[200px] items-center justify-center text-center text-sm text-warn">{(q.error as ApiError).message}</div>}
          {d && <AnalysisChart d={d} layers={layers} />}
        </div>
        <p className="mt-2 text-[11px] text-secondary">{t("chartNote")}</p>
      </Card>

      {d && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardTitle>{tf} · {t("trend")}</CardTitle>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-secondary">
              <dt>{t("external")}</dt><dd className="text-right"><Badge tone={trendTone(d.trend?.external)}>{d.trend?.external}</Badge></dd>
              <dt>{t("internal")}</dt><dd className="text-right"><Badge tone={trendTone(d.trend?.internal)}>{d.trend?.internal}</Badge></dd>
              <dt>{t("regime")}</dt><dd className="text-right text-white">{d.regime?.regime.replace("_", " ")}</dd>
              <dt>{t("volatility")}</dt><dd className="text-right text-white">{d.regime?.volatility}{d.regime?.atr_percentile != null && ` · ${d.regime.atr_percentile}%`}</dd>
              <dt>{t("lastBreak")}</dt><dd className="text-right text-xs">{breakText(d.last_break, utc, t("noBreak"))}</dd>
            </dl>
          </Card>
          <Card>
            <CardTitle>{t("indicators")}</CardTitle>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm tabular-nums text-secondary">
              <dt><span className="text-[#F5B942]">●</span> EMA 20</dt><dd className="text-right text-white">{n2(ind?.ema20)}</dd>
              <dt><span className="text-[#38BDF8]">●</span> EMA 50</dt><dd className="text-right text-white">{n2(ind?.ema50)}</dd>
              <dt><span className="text-[#C084FC]">●</span> EMA 200</dt><dd className="text-right text-white">{n2(ind?.ema200)}</dd>
              <dt>RSI 14</dt><dd className="text-right text-white">{n2(ind?.rsi14)}</dd>
              <dt>ATR 14</dt><dd className="text-right text-white">{n2(ind?.atr14)}</dd>
            </dl>
          </Card>
          <Card>
            <CardTitle>{t("pdZone")}</CardTitle>
            {pd?.available ? (
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm tabular-nums text-secondary">
                <dt>{t("range")}</dt><dd className="text-right text-white">{n2(pd.range_low?.price)} – {n2(pd.range_high?.price)}</dd>
                <dt>{t("eq")}</dt><dd className="text-right text-white">{n2(pd.equilibrium)}</dd>
                <dt>{t("price")}</dt><dd className="text-right text-white">{n2(pd.current_price)} · {pd.position_pct}%</dd>
                <dt>{t("status")}</dt><dd className="text-right"><Badge tone={pd.zone === "premium" ? "bad" : pd.zone === "discount" ? "ok" : "warn"}>{pd.zone?.replace("_", " ")}</Badge></dd>
                <dt>{t("activeFvg")}</dt><dd className="text-right text-white">{d.active_fvgs}</dd>
                <dt>{t("activeOb")}</dt><dd className="text-right text-white">{d.active_order_blocks}</dd>
              </dl>) : <p className="mt-3 text-sm text-secondary">{t("notAvailable")}{pd?.reason ? ` · ${pd.reason}` : ""}</p>}
          </Card>
        </div>)}

      {mtf.data && <Card><CardTitle>{t("mtfTitle")}</CardTitle><div className="mt-3"><MtfTable d={mtf.data} /></div>
        <p className="mt-2 text-[11px] text-secondary">{t("mtfNote")}</p></Card>}
    </div>
  );
}

export type { Trend };
