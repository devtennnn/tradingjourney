"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CURRENT_PHASE, SECTIONS, hrefOf } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { supabase } from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { sectionText, useLang, useT } from "@/lib/i18n";

function Logo() {
  const t = useT();
  return (
    <Link href="/" className="flex items-center gap-2">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-sm font-black text-primary">Au</span>
      <span className="leading-tight">
        <span className="block text-sm font-extrabold tracking-wide text-white">AURUM ENGINE</span>
        <span className="block text-[11px] text-secondary">{t("tagline")}</span>
      </span>
    </Link>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const session = useSession((s) => s.session);
  const t = useT();
  const lang = useLang((s) => s.lang), setLang = useLang((s) => s.set);
  const nav = (
    <nav aria-label="AURUM sections" className="flex flex-col gap-0.5">
      {SECTIONS.map((s) => {
        const href = hrefOf(s), active = href === "/" ? path === "/" : path.startsWith(href);
        return (
          <Link key={s.slug} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
            className={cn("flex items-center justify-between rounded-lg px-3 py-2 text-sm",
              active ? "bg-primary/10 font-semibold text-primary" : "text-secondary hover:bg-white/5 hover:text-white")}>
            <span>{sectionText(s, lang).label}</span>
            {s.phase > CURRENT_PHASE && <span className="text-[10px] text-secondary/60">{t("phase")} {s.phase}</span>}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="hidden border-r border-line bg-bg p-4 lg:block">
        <div className="mb-6"><Logo /></div>
        {nav}
        <a href="/" className="mt-6 block px-3 text-xs text-secondary hover:text-white">{t("back")}</a>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-bg/90 px-4 backdrop-blur">
          <div className="lg:hidden"><Logo /></div>
          <div className="hidden text-xs text-secondary lg:block">{t("topNote")}</div>
          <div className="flex items-center gap-2">
            <button className="rounded-lg border border-line px-2.5 py-1 text-xs text-white hover:border-primary/60" lang={lang === "en" ? "km" : "en"}
              onClick={() => setLang(lang === "en" ? "km" : "en")} aria-label={lang === "en" ? "ប្តូរទៅភាសាខ្មែរ" : "Switch to English"}>{t("lang")}</button>
            {session
              ? <button className="text-xs text-secondary hover:text-white" onClick={() => supabase()?.auth.signOut()}>{t("signOut")}</button>
              : <Link href="/login" className="text-xs font-semibold text-primary">{t("signIn")}</Link>}
            <button className="rounded-lg border border-line px-3 py-1.5 text-xs text-white lg:hidden" aria-expanded={open}
              onClick={() => setOpen((o) => !o)}>{t("menu")}</button>
          </div>
        </header>
        {open && <div className="border-b border-line bg-bg p-3 lg:hidden">{nav}</div>}
        <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
        <footer className="px-4 pb-8 text-center text-[11px] text-secondary/70">
          {t("footer")}
        </footer>
      </div>
    </div>
  );
}
