"use client";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Same Supabase project and default storage key as aromx.trade: served from aromx.trade/aurum, a member who is
// signed in to AROM TRADE is already signed in here.
let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  if (!client) client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}
