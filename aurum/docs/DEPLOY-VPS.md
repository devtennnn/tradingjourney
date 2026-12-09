# AURUM ENGINE: VPS deployment (draft, completed in Phase 8)

Not tested yet: this environment has no Docker daemon and no VPS. These steps are the plan.

1. **Server.** Ubuntu 24.04 with 2 vCPU and 4 GB RAM is enough for Phases 1 to 4. Install Docker and the compose
   plugin. Open only 22, 80 and 443.
2. **Code and config.** `git clone`, then `cp aurum/.env.example aurum/.env` and fill in the values (see the comments
   in that file).
3. **Database.** Run `aurum/db/migrations/0001_aurum_foundation.sql` once, from the Supabase SQL editor or with
   `psql`. It is idempotent.
4. **Start.** `cd aurum && docker compose up -d --build`. Check with `curl 127.0.0.1:8000/health`.
5. **Nginx and HTTPS.** Proxy `aurum.<host>` to `127.0.0.1:3000` (web) and `/aurum-api/` to `127.0.0.1:8000` (api).
   Issue certificates with certbot and add HSTS.
6. **Put it under aromx.trade.** Add Vercel rewrites `/aurum/:path*` → `https://<vps-host>/aurum/:path*` and
   `/aurum-api/:path*` → `https://<vps-host>/:path*`. Members then use one origin, and the login is shared.
