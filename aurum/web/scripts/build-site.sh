#!/usr/bin/env bash
# Builds AURUM's web pages as static files and puts them in <repo>/aurum-app, which aromx.trade serves at /aurum
# (rewrite in the root vercel.json). Run after any change in aurum/web, then commit aurum-app/.
# Only public values are baked in: the Supabase URL and publishable key that index.html already ships.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(cd ../.. && pwd)"
URL=$(grep -o 'https://[a-z0-9]*\.supabase\.co' "$ROOT/index.html" | head -1)
KEY=$(grep -o 'sb_publishable_[A-Za-z0-9_-]*' "$ROOT/index.html" | head -1)
[ -n "$URL" ] && [ -n "$KEY" ] || { echo "Supabase URL / key not found in index.html" >&2; exit 1; }
rm -rf .next out
AURUM_EXPORT=1 NEXT_PUBLIC_SUPABASE_URL="$URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$KEY" NEXT_PUBLIC_AURUM_API_URL="/api/aurum" npx next build
rm -rf "$ROOT/aurum-app"
cp -r out "$ROOT/aurum-app" && rm -rf out
echo "aurum-app/ updated ($(find "$ROOT/aurum-app" -type f | wc -l) files)"
