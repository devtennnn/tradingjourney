# AURUM ENGINE: security checklist

✅ = in place in Phase 1 (with a test where marked 🧪). ⬜ = planned, with the phase.

## Identity and access
- ✅🧪 The API trusts only Supabase access tokens it has verified (signature via JWKS or the HS256 secret, `iss`,
  `aud=authenticated`, `exp`). `alg: none` and unknown algorithms are rejected.
- ✅🧪 Service-role and anon tokens are not accepted as a member.
- ✅🧪 The plan is resolved on the server from `public.profiles`. Nothing the browser sends can raise it.
- ✅ Admin is taken from `profiles.is_admin` on the server. Admin endpoints come in Phase 7, behind a server-side check.
- ⬜ Per-endpoint plan gates and daily quotas, enforced from `usage_logs` (Phase 4 / 7).

## Data
- ✅ Schema `aurum` has no grants to `anon` or `authenticated` and is not exposed by the REST API. RLS is on for all 13
  tables, with owner policies on member rows.
- ✅🧪 Signal parameters are immutable (database trigger). A closed signal cannot change status.
- ✅ All SQL uses bound parameters (SQLAlchemy `text()` with parameters). There is no string-built SQL.
- ⬜ A dedicated Postgres role for the API with access to `aurum.*` and read-only access to the reused `public` tables
  (Phase 8, before production).

## Secrets
- ✅ Secrets come only from the environment (`aurum/.env` on the server, which is git-ignored). The web bundle
  receives only the public Supabase URL, the anon key and the API address.
- ✅ No secret appears in code, docs or `.env.example`.
- ✅ The model and provider names are stored for admins only (`agent_results.model`) and are never sent to members.

## Transport and abuse
- ✅🧪 Rate limit: 60 requests per minute per token or IP, then 429 with Retry-After. It moves to Redis when there is
  more than one worker (Phase 2).
- ✅ Security headers on the API and the web app (nosniff, referrer policy, frame deny on web). CORS allows only the
  configured origins and no credentials.
- ✅ OpenAPI and docs are disabled when `AURUM_ENV=production`.
- ⬜ HTTPS (Let's Encrypt), HSTS and request size limits in Nginx (Phase 8).
- ⬜ Payment webhooks: KHQR webhooks already exist and are validated in `supabase/functions/khqr*`. AURUM reads the
  results and does not receive the webhooks itself.

## Trading safety
- ✅🧪 A decision cannot be BUY or SELL with missing data, rejection reasons, a wrong-side stop or no evidence.
- ✅ No order execution code exists.
- ⬜ An LLM output is schema-checked, and any number in it must match the deterministic inputs (Phase 4).
