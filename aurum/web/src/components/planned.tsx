import type { Section } from "@/lib/nav";
import { Badge } from "./ui/badge";
import { Card, CardTitle } from "./ui/card";

export function Planned({ s }: { s: Section }) {
  return (
    <Card>
      <div className="flex items-center justify-between"><CardTitle>Planned</CardTitle><Badge>Not live yet</Badge></div>
      <ul className="mt-3 space-y-1.5 text-sm text-secondary">{s.planned.map((p) => <li key={p}>• {p}</li>)}</ul>
    </Card>
  );
}
