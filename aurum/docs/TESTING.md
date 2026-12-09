# AURUM ENGINE: tests

## API
```bash
cd aurum/api
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m pytest -q
```

DB integration tests run only when `AURUM_TEST_DATABASE_URL` points at a **disposable** Postgres (never production)
that has a `public.profiles` table and the migration applied:
```bash
createdb aurum_test
psql aurum_test -c "create role anon; create role authenticated; create schema auth;
  create function auth.uid() returns uuid language sql as 'select null::uuid';
  create table public.profiles (id uuid primary key, is_admin boolean default false, is_premium boolean default false,
    premium_until timestamptz, elite_until timestamptz, ultra_until timestamptz);"
psql aurum_test -f ../db/migrations/0001_aurum_foundation.sql
AURUM_TEST_DATABASE_URL="postgresql+psycopg://postgres@localhost/aurum_test" .venv/bin/python -m pytest -q
```

## Web
```bash
cd aurum/web
npm ci
npm test          # unit tests (node --test)
npm run typecheck
npm run build
```
