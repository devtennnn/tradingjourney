import { notFound } from "next/navigation";
import { Planned } from "@/components/planned";
import { Badge } from "@/components/ui/badge";
import { SECTIONS, sectionBySlug } from "@/lib/nav";

export const dynamicParams = false;
export function generateStaticParams() {
  return SECTIONS.filter((s) => s.slug && s.slug !== "settings").map((s) => ({ section: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ section: string }> }) {
  const s = sectionBySlug((await params).section);
  return { title: s ? `${s.label} · AURUM ENGINE` : "AURUM ENGINE" };
}

export default async function SectionPage({ params }: { params: Promise<{ section: string }> }) {
  const s = sectionBySlug((await params).section);
  if (!s) notFound();
  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center gap-2"><h1 className="text-2xl font-extrabold text-white sm:text-3xl">{s.label}</h1><Badge>Phase {s.phase}</Badge></div>
        <p className="mt-1 text-sm text-secondary">{s.summary}</p>
      </div>
      <Planned s={s} />
    </div>
  );
}
