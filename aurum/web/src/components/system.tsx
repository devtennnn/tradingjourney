"use client";
import { useQuery } from "@tanstack/react-query";
import { getHealth } from "@/lib/api";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

export function SystemCard() {
  const h = useQuery({ queryKey: ["health"], queryFn: getHealth, refetchInterval: 60_000 });
  return (
    <Card>
      <div className="flex items-center justify-between"><CardTitle>System</CardTitle>
        {h.data ? <Badge tone={h.data.status === "ok" ? "ok" : "warn"}>{h.data.status === "ok" ? "Online" : "Degraded"}</Badge>
          : h.error ? <Badge tone="bad">Offline</Badge> : <Badge>Checking</Badge>}</div>
      <div className="mt-3 text-sm text-secondary">
        {h.error && <p className="text-warn">{(h.error as Error).message}</p>}
        {h.data && (<>
          <p>API v{h.data.version} · database: <span className="text-white">{h.data.checks.database}</span></p>
          <p className="mt-2 text-xs">Not built yet (shown so nothing here is mistaken for live analysis):</p>
          <ul className="mt-1 list-disc pl-5 text-xs">{h.data.not_built_yet.map((x) => <li key={x}>{x}</li>)}</ul>
        </>)}
      </div>
    </Card>
  );
}
