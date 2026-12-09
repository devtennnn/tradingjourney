import { AccountCard } from "@/components/account";
import { Planned } from "@/components/planned";
import { sectionBySlug } from "@/lib/nav";

export const metadata = { title: "Settings · AURUM ENGINE" };

export default function Settings() {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold text-white sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-secondary">Your plan comes from your AROM TRADE account and is checked on the server.</p>
      </div>
      <AccountCard />
      <Planned s={sectionBySlug("settings")!} />
    </div>
  );
}
