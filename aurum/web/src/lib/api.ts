"use client";
import { supabase } from "./supabase";

export const API_URL = (process.env.NEXT_PUBLIC_AURUM_API_URL || "").replace(/\/$/, "");

export type Entitlements = {
  plan: string; daily_analyses: number; daily_backtests: number; signal_history_days: number;
  news_intelligence: boolean; performance_analytics: boolean; strategy_lab: boolean; advanced_risk: boolean; priority: number;
};
export type Me = { id: string; email: string | null; is_admin: boolean; plan: string; entitlements: Entitlements;
                   usage_today: { analyses: number; backtests: number } };
export type Health = { service: string; version: string; time: string; status: "ok" | "degraded";
                       checks: Record<string, string>; not_built_yet: string[] };

export type Quality = "VERIFIED" | "DEGRADED" | "STALE" | "UNAVAILABLE";
export type FrameStatus = { status: Quality; freshness: "REALTIME" | "DELAYED" | "HISTORICAL" | null; last_candle_open: number | null;
  last_candle_close: number | null; lag_s: number | null; candles: number; source: string | null; provider: string | null;
  derived: boolean; built_from: string | null; issues: string[]; provider_errors: string[] };
export type Snapshot = { instrument: string; as_of: number; market_open: boolean; sessions: string[];
  price: { value: number; kind: string; timeframe: string; at: number; source: string; derived: boolean; status: Quality; freshness: string | null } | null;
  quote: { bid: number; ask: number; spread: number; at: number; source: string | null } | null;
  spread_status: "OK" | "UNAVAILABLE"; data_quality: Quality; analysis_ready: boolean; timeframes: Record<string, FrameStatus> };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function call<T>(path: string, auth: boolean): Promise<T> {
  if (!API_URL) throw new ApiError(0, "AURUM API address is not configured");
  const headers: Record<string, string> = { Accept: "application/json" };
  if (auth) {
    const { data } = (await supabase()?.auth.getSession()) ?? { data: { session: null } };
    if (!data.session) throw new ApiError(401, "Sign in required");
    headers.Authorization = "Bearer " + data.session.access_token;
  }
  let r: Response;
  try {
    r = await fetch(API_URL + path, { headers, cache: "no-store" });
  } catch {
    throw new ApiError(0, "AURUM API is unreachable");
  }
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail || msg; } catch { /* not JSON */ }
    throw new ApiError(r.status, msg);
  }
  return r.json() as Promise<T>;
}

export const getHealth = () => call<Health>("/health", false);
export const getMe = () => call<Me>("/v1/me", true);
export const getSnapshot = () => call<Snapshot>("/v1/market/snapshot", true);

// ---------- Phase 3 analysis ----------
export type Trend = "BULLISH" | "BEARISH" | "NEUTRAL";
export type Break = { kind: "BOS" | "CHOCH" | "MSS"; counter_trend: boolean; displacement: boolean; direction: "bullish" | "bearish";
  scope: "internal" | "external"; level: number; swing_time: number; break_time: number; confirmed_at: number; close: number };
export type PremiumDiscount = { source: string; available: boolean; reason?: string; range_high?: { price: number }; range_low?: { price: number };
  equilibrium?: number; current_price?: number; position_pct?: number; zone?: string; range_broken?: boolean };
export type Regime = { regime: "TRENDING_UP" | "TRENDING_DOWN" | "RANGING" | "TRANSITION"; volatility: string; atr_percentile: number | null; ema_stack: string };
export type TfSummary = { timeframe: string; status: "OK" | "INSUFFICIENT" | "MISSING"; candles: number; reason?: string;
  data_quality?: Quality; last_close?: number; last_price?: number; trend?: { external: Trend; internal: Trend }; regime?: Regime;
  indicators?: { ema20: number | null; ema50: number | null; ema200: number | null; rsi14: number | null; atr14: number | null };
  premium_discount?: PremiumDiscount; last_break?: Break | null; active_fvgs?: number; active_order_blocks?: number; recent_sweeps?: Sweep[] };
export type Mtf = { by_timeframe: Record<string, Trend>; alignment: string; htf_bias: string; ltf_bias: string; note: string };
export type AnalysisHead = { instrument: string; as_of: number; data_status: string; stage: string; disclaimer: string;
  reference_source: string | null; missing: { timeframe: string; reason: string | null }[]; mtf: Mtf };
export type MtfResponse = AnalysisHead & { timeframes: Record<string, TfSummary> };
export type Level = { name: string; side: "BSL" | "SSL"; price: number; from?: number; to?: number; created_at?: number; scope?: string;
  status: string; touched_at?: number | null; forming?: boolean };
export type EqualLevel = { type: "EQH" | "EQL"; side: "BSL" | "SSL"; price: number; zone_top: number; zone_bottom: number; created_at: number; status: string };
export type Sweep = { sweep_type: string; level: { name: string; side: "BSL" | "SSL"; price: number; scope?: string }; sweep_extreme: number;
  sweep_time: number; confirmation_price: number | null; confirmed_at: number | null; status: "confirmed" | "pending" | "failed" };
export type Fvg = { type: "bullish" | "bearish"; upper: number; lower: number; candle1_time: number; created_at: number; status: string;
  filled_pct: number; displacement: boolean; invalidated_at: number | null };
export type Zone = { direction: "bullish" | "bearish"; top: number; bottom: number; candle_time?: number; from_order_block?: number;
  created_at: number; status: string; invalidated_at: number | null };
export type TfDetail = TfSummary & {
  breaks: Break[]; sweeps: Sweep[]; fair_value_gaps: Fvg[]; order_blocks: Zone[]; breaker_blocks: Zone[];
  liquidity: { reference_levels: Level[]; swing_levels: Level[]; equal_highs: EqualLevel[]; equal_lows: EqualLevel[] };
  chart?: { candles: [number, number, number, number, number][]; ema20: (number | null)[]; ema50: (number | null)[]; ema200: (number | null)[] } };
export type TfResponse = AnalysisHead & { detail: TfDetail };

export const getMtf = () => call<MtfResponse>("/v1/analysis/mtf", true);
export const getTimeframe = (tf: string, chart = 300) => call<TfResponse>(`/v1/analysis/timeframe?tf=${tf}&chart=${chart}`, true);
