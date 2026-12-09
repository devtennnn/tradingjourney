"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ApiError, getMe } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

const PLAN_LABEL: Record<string, string> = { free: "Free", premium: "Premium", elite: "Elite", ultra: "Ultra" };

export function AccountCard() {
  const { session, ready, configured } = useSession();
  const me = useQuery({ queryKey: ["me", session?.user.id], queryFn: getMe, enabled: !!session });
  return (
    <Card>
      <div className="flex items-center justify-between"><CardTitle>Your plan</CardTitle>
        {me.data && <Badge tone={me.data.plan === "free" ? "muted" : "ok"}>{PLAN_LABEL[me.data.plan] ?? me.data.plan}</Badge>}</div>
      <div className="mt-3 text-sm text-secondary">
        {!configured && <p>Sign-in is not configured on this server (missing Supabase settings).</p>}
        {configured && !ready && <p>Checking your session…</p>}
        {configured && ready && !session && (
          <p>Sign in with your AROM TRADE account to see your plan. <Link className="font-semibold text-primary" href="/login">Sign in</Link></p>)}
        {session && me.isLoading && <p>Loading your plan…</p>}
        {session && me.error && <p className="text-warn">{(me.error as ApiError).message}</p>}
        {me.data && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <dt>AI analyses today</dt><dd className="text-right text-white">{me.data.usage_today.analyses} / {me.data.entitlements.daily_analyses}</dd>
            <dt>Backtests today</dt><dd className="text-right text-white">{me.data.usage_today.backtests} / {me.data.entitlements.daily_backtests}</dd>
            <dt>Signal history</dt><dd className="text-right text-white">{me.data.entitlements.signal_history_days} days</dd>
            <dt>Strategy Lab</dt><dd className="text-right text-white">{me.data.entitlements.strategy_lab ? "Included" : "Elite and Ultra"}</dd>
          </dl>
        )}
        {me.data && me.data.plan !== "ultra" && <a href="/pricing" className="mt-3 inline-block text-xs font-semibold text-primary">Compare plans →</a>}
      </div>
    </Card>
  );
}
