import { AccountCard } from "@/components/account";
import { Planned, SectionHeader } from "@/components/planned";
import { sectionBySlug } from "@/lib/nav";

export const metadata = { title: "Settings · AURUM ENGINE" };

export default function Settings() {
  return (
    <div className="space-y-5">
      <SectionHeader s={sectionBySlug("settings")!} intro="settingsIntro" />
      <AccountCard />
      <Planned s={sectionBySlug("settings")!} />
    </div>
  );
}
