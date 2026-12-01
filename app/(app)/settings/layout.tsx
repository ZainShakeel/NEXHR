import { requireAdmin } from "@/lib/permissions";
import { SETTINGS_NAV } from "@/lib/nav";
import { SettingsNav } from "./SettingsNav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  return (
    <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
      <SettingsNav items={SETTINGS_NAV} />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
