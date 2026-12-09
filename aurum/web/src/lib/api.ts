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
