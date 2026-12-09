"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ApiError, getSnapshot, type Quality } from "@/lib/api";
import { useLang, useT } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

const TONE: Record<Quality, "ok" | "warn" | "bad" | "muted"> = { VERIFIED: "ok", DEGRADED: "warn", STALE: "warn", UNAVAILABLE: "bad" };

function age(s: number | null) {
  if (s == null) return "–";
  if (s < 90) return `${s}s`;
  if (s < 5400) return `${Math.round(s / 60)}m`;
  if (s < 172800) return `${Math.round(s / 3600)}h`;
  return `${Math.round(s / 86400)}d`;
}

export function MarketCard() {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const { session, ready, configured } = useSession();
  const q = useQuery({ queryKey: ["snapshot", session?.user.id], queryFn: getSnapshot, enabled: !!session, refetchInterval: 30_000 });
  const d = q.data;
  const time = (ts: number) => new Date(ts * 1000).toLocaleString(lang === "km" ? "km-KH" : "en-GB",
    { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short", timeZone: "UTC" }) + " UTC";

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t("market")}</CardTitle>
        {d ? <Badge tone={TONE[d.data_quality]}>{d.data_quality}</Badge> : q.error ? <Badge tone="bad">UNAVAILABLE</Badge> : null}
      </div>

      {(!configured || (ready && !session)) && (
        <p className="mt-3 text-sm text-secondary">{t("signInMarket")} {configured && <Link className="font-semibold text-primary" href="/login">{t("signIn")}</Link>}</p>)}
      {session && q.isLoading && <p className="mt-3 text-sm text-secondary">…</p>}
      {session && q.error && <p className="mt-3 text-sm text-warn">{(q.error as ApiError).message}</p>}

      {d && (<>
        <div className="mt-3 grid gap-4 sm:grid-cols-[1.2fr_1fr]">
          <div>
            <div className="text-xs text-secondary">{t("price")}</div>
            {d.price ? (<>
              <div className="mt-0.5 text-3xl font-extrabold tabular-nums text-white">{d.price.value.toFixed(2)}</div>
              <div className="text-xs text-secondary">{t("lastClose", { tf: d.price.timeframe })} · {time(d.price.at)}</div>
              {d.price.derived && <p className="mt-2 text-xs text-warn">{t("derived")}</p>}
            </>) : <p className="mt-1 text-sm text-warn">{t("noPrice")}</p>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm text-secondary">
            <dt>{t("status")}</dt>
            <dd className="text-right"><Badge tone={d.market_open ? "ok" : "muted"}>{d.market_open ? t("marketOpen") : t("marketClosed")}</Badge></dd>
            <dt>{t("sessions")}</dt>
            <dd className="text-right text-white">{d.sessions.length ? d.sessions.map((s) => s.replace(/_/g, " ")).join(" · ") : t("noSession")}</dd>
            <dt>{t("spread")}</dt>
            <dd className="text-right text-white">{d.quote ? d.quote.spread.toFixed(2) : <span className="text-xs text-secondary">{t("spreadNA")}</span>}</dd>
            <dt>{t("dataQuality")}</dt>
            <dd className={"text-right text-xs " + (d.analysis_ready ? "text-primary" : "text-warn")}>{d.analysis_ready ? t("readyYes") : t("readyNo")}</dd>
          </dl>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[340px] text-left text-xs">
            <thead className="text-secondary">
              <tr className="border-b border-line"><th className="py-1.5 pr-2 font-medium">{t("tf")}</th><th className="pr-2 font-medium">{t("status")}</th>
                <th className="hidden pr-2 font-medium sm:table-cell">{t("freshness")}</th><th className="hidden pr-2 font-medium sm:table-cell">{t("lastCandle")}</th><th className="font-medium">{t("lag")}</th></tr>
            </thead>
            <tbody>
              {Object.entries(d.timeframes).map(([tf, f]) => (
                <tr key={tf} className="border-b border-line/60 align-top">
                  <td className="py-1.5 pr-2 font-semibold text-white">{tf}{f.built_from && <span className="block font-normal text-secondary">{t("builtFrom", { tf: f.built_from })}</span>}</td>
                  <td className="pr-2"><Badge tone={TONE[f.status]}>{f.status}</Badge>
                    {f.issues.length > 0 && <span className="mt-0.5 block break-all text-[10px] text-secondary" title={f.issues.join(", ")}>{f.issues.slice(0, 3).join(", ")}</span>}</td>
                  <td className="hidden pr-2 text-secondary sm:table-cell">{f.freshness ?? "–"}</td>
                  <td className="hidden pr-2 tabular-nums text-secondary sm:table-cell">{f.last_candle_close ? time(f.last_candle_close) : "–"}</td>
                  <td className="tabular-nums text-secondary">{age(f.lag_s)}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[11px] text-secondary/80">{t("source")}: {d.price?.source ?? Object.values(d.timeframes).find((f) => f.status !== "UNAVAILABLE" && f.source)?.source ?? "–"} · {t("updated")} {time(d.as_of)}</p>
      </>)}
    </Card>
  );
}
