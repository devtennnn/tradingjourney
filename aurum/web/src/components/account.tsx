"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ApiError, getMe } from "@/lib/api";
import { useSession } from "@/lib/session";
import { useT } from "@/lib/i18n";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

const PLAN_LABEL: Record<string, string> = { free: "Free", premium: "Premium", elite: "Elite", ultra: "Ultra" };

export function AccountCard() {
  const { session, ready, configured } = useSession();
  const t = useT();
  const me = useQuery({ queryKey: ["me", session?.user.id], queryFn: getMe, enabled: !!session });
  return (
    <Card>
      <div className="flex items-center justify-between"><CardTitle>{t("yourPlan")}</CardTitle>
        {me.data && <Badge tone={me.data.plan === "free" ? "muted" : "ok"}>{PLAN_LABEL[me.data.plan] ?? me.data.plan}</Badge>}</div>
      <div className="mt-3 text-sm text-secondary">
        {!configured && <p>{t("noAuthCfg")}</p>}
        {configured && !ready && <p>{t("checking")}</p>}
        {configured && ready && !session && (
          <p>{t("signInToSee")} <Link className="font-semibold text-primary" href="/login">{t("signIn")}</Link></p>)}
        {session && me.isLoading && <p>{t("loadingPlan")}</p>}
        {session && me.error && <p className="text-warn">{(me.error as ApiError).message}</p>}
        {me.data && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            <dt>{t("analysesToday")}</dt><dd className="text-right text-white">{me.data.usage_today.analyses} / {me.data.entitlements.daily_analyses}</dd>
            <dt>{t("backtestsToday")}</dt><dd className="text-right text-white">{me.data.usage_today.backtests} / {me.data.entitlements.daily_backtests}</dd>
            <dt>{t("history")}</dt><dd className="text-right text-white">{me.data.entitlements.signal_history_days} {t("days")}</dd>
            <dt>{t("strategyLab")}</dt><dd className="text-right text-white">{me.data.entitlements.strategy_lab ? t("included") : t("eliteUltra")}</dd>
          </dl>
        )}
        {me.data && me.data.plan !== "ultra" && <a href="/pricing" className="mt-3 inline-block text-xs font-semibold text-primary">{t("compare")}</a>}
      </div>
    </Card>
  );
}
