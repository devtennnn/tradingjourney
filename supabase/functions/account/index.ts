// Supabase Edge Function: "account"
//   { action:"login",  username, password }   -> { session:{access_token,refresh_token} }   (username OR email accepted)
//   { action:"resend", username }             -> re-sends the sign-up verification email (always answers ok)
//   { action:"forgot", username, redirectTo } -> sends a password-reset email (always answers ok)
//   { action:"change_password", current_password, new_password }  (needs the logged-in user's token; 15-day cooldown)
//   { action:"set_password", new_password }   (needs the logged-in user's token) first password for an account made by
//        "Continue with Telegram" (address tg<id>@telegram.aromx.trade): it has no password, so there is no "current password".
//        Works once: afterwards app_metadata.tg_pw_set is true and change_password (with the current password) applies.
// Why a function: the browser must never be able to look up an email from a username, so that lookup happens here.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const env = (k: string, d = "") => Deno.env.get(k) ?? d;
const COOLDOWN_DAYS = 15;   // keep equal to public.profile_cooldown() in the SQL
const TG_MAIL = /@telegram\.aromx\.trade$/i;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = env("SUPABASE_URL"), anon = env("SUPABASE_ANON_KEY"), service = env("SUPABASE_SERVICE_ROLE_KEY");
    const opts = { auth: { persistSession: false, autoRefreshToken: false } };
    const admin = createClient(url, service, opts);
    const anonClient = () => createClient(url, anon, opts);
    const body = await req.json().catch(() => ({}));

    const resolveEmail = async (ident: unknown): Promise<string | null> => {
      const s = String(ident ?? "").trim();
      if (!s) return null;
      if (s.includes("@")) return s.toLowerCase();
      const { data } = await admin.from("profiles").select("id").eq("username", s.toLowerCase()).maybeSingle();
      if (!data) return null;
      const u = await admin.auth.admin.getUserById(data.id);
      return u.data?.user?.email ?? null;
    };

    if (body.action === "login") {
      const email = await resolveEmail(body.username), password = String(body.password ?? "");
      if (!email || !password) return json({ error: "invalid_credentials" }, 400);
      const { data, error } = await anonClient().auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        return json({ error: /not confirmed/i.test(error?.message ?? "") ? "email_not_confirmed" : "invalid_credentials" }, 400);
      }
      return json({ session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } });
    }

    if (body.action === "resend") {
      const email = await resolveEmail(body.username);
      if (email) await anonClient().auth.resend({ type: "signup", email });
      return json({ ok: true });
    }

    if (body.action === "forgot") {
      const email = await resolveEmail(body.username);
      if (email) await anonClient().auth.resetPasswordForEmail(email, body.redirectTo ? { redirectTo: String(body.redirectTo) } : undefined);
      return json({ ok: true });
    }

    if (body.action === "change_password" || body.action === "set_password") {
      const userClient = createClient(url, anon, { ...opts, global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user || !user.email) return json({ error: "unauthorized" }, 401);

      const first = body.action === "set_password";
      const cur = String(body.current_password ?? ""), next = String(body.new_password ?? "");
      if (next.length < 8 || next.length > 72) return json({ error: "weak_password" }, 400);
      if (!first && next === cur) return json({ error: "same_password" }, 400);

      const { data: prof } = await admin.from("profiles").select("password_changed_at").eq("id", user.id).maybeSingle();
      if (first) {
        // only a Telegram-made account that never had a password; anyone else must give the current password
        if (!TG_MAIL.test(user.email) || user.app_metadata?.tg_pw_set || prof?.password_changed_at) return json({ error: "not_allowed" }, 403);
      } else {
        if (prof?.password_changed_at) {
          const nextAt = new Date(new Date(prof.password_changed_at).getTime() + COOLDOWN_DAYS * 86_400_000);
          if (nextAt > new Date()) return json({ error: "cooldown", next: nextAt.toISOString() }, 429);
        }
        const check = await anonClient().auth.signInWithPassword({ email: user.email, password: cur });
        if (check.error) return json({ error: "wrong_password" }, 400);
      }

      const up = await admin.auth.admin.updateUserById(user.id, first
        ? { password: next, app_metadata: { ...(user.app_metadata ?? {}), tg_pw_set: true } }
        : { password: next });
      if (up.error) return json({ error: up.error.message }, 400);
      const now = new Date();
      await admin.from("profiles").update({ password_changed_at: now.toISOString() }).eq("id", user.id);
      return json({ ok: true, next: new Date(now.getTime() + COOLDOWN_DAYS * 86_400_000).toISOString() });
    }

    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
