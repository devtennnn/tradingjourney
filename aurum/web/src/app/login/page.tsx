"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";

export default function Login() {
  const router = useRouter();
  const configured = useSession((s) => s.configured);
  const [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const sb = supabase(); if (!sb) return;
    setBusy(true); setErr("");
    const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setErr(error.message); else router.push("/");
  }

  return (
    <div className="mx-auto max-w-sm">
      <h1 className="text-2xl font-extrabold text-white">Sign in</h1>
      <p className="mt-1 text-sm text-secondary">Use your AROM TRADE account. There is no separate AURUM account.</p>
      <Card className="mt-5">
        {!configured ? <p className="text-sm text-warn">Sign-in is not configured on this server.</p> : (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-xs text-secondary">Email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-white" /></label>
            <label className="block text-xs text-secondary">Password
              <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm text-white" /></label>
            {err && <p role="alert" className="text-sm text-bear">{err}</p>}
            <Button type="submit" disabled={busy} className="w-full">{busy ? "Signing in…" : "Sign in"}</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
