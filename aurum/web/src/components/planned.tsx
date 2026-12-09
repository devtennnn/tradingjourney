"use client";
import type { Section } from "@/lib/nav";
import { sectionText, useLang, useT } from "@/lib/i18n";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

export function Planned({ s }: { s: Section }) {
  const t = useT();
  const planned = sectionText(s, useLang((x) => x.lang)).planned;
  return (
    <Card>
      <div className="flex items-center justify-between"><CardTitle>{t("planned")}</CardTitle><Badge>{t("notLive")}</Badge></div>
      <ul className="mt-3 space-y-1.5 text-sm text-secondary">{planned.map((p) => <li key={p}>• {p}</li>)}</ul>
    </Card>
  );
}

export function SectionHeader({ s, intro }: { s: Section; intro?: "dashIntro" | "settingsIntro" }) {
  const t = useT();
  const txt = sectionText(s, useLang((x) => x.lang));
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">{txt.label}</h1>
        {!intro && <Badge>{t("phase")} {s.phase}</Badge>}
      </div>
      <p className="mt-1 text-sm text-secondary">{intro ? t(intro) : txt.summary}</p>
    </div>
  );
}
