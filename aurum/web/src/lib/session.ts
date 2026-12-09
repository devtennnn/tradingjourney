"use client";
import type { Session } from "@supabase/supabase-js";
import { create } from "zustand";
import { supabase } from "./supabase";

type S = { session: Session | null; ready: boolean; configured: boolean; init: () => () => void };

export const useSession = create<S>((set) => ({
  session: null,
  ready: false,
  configured: true,
  init: () => {
    const sb = supabase();
    if (!sb) { set({ ready: true, configured: false }); return () => {}; }
    sb.auth.getSession().then(({ data }) => set({ session: data.session, ready: true }));
    const { data } = sb.auth.onAuthStateChange((_e, session) => set({ session, ready: true }));
    return () => data.subscription.unsubscribe();
  },
}));
