import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Banknote, BarChart3, Briefcase, CalendarDays, Clock, HandCoins, Laptop, Receipt, ScrollText, TimerOff, UserMinus, Users } from "lucide-react";
import { requireSession } from "@/lib/session";
import { reportAccess, reportsFor } from "@/lib/reports";
import { Card, EmptyState, PageHeader } from "@/components/ui";

export const metadata = { title: "Reports" };

const ICONS: Record<string, React.ReactNode> = {
  headcount: <Users />, turnover: <UserMinus />, recruitment: <Briefcase />, attendance: <Clock />, "late-absence": <TimerOff />, leave: <CalendarDays />,
  payroll: <Banknote />, "salary-register": <ScrollText />, loans: <HandCoins />, expenses: <Receipt />, assets: <Laptop />,
};
const GROUPS = ["People", "Time", "Pay", "Workplace"] as const;

export default async function ReportsPage() {
  const s = await requireSession();
  const access = await reportAccess(s);
  if (!access) redirect("/dashboard");
  const reports = reportsFor(access);
  return (
    <>
      <PageHeader title="Reports" description={access.admin ? "Analytics across the whole company. Every report can be filtered, printed and exported to CSV." : "Analytics for the people who report to you. Every report can be filtered, printed and exported to CSV."} />
      {reports.length === 0 ? <Card><EmptyState icon={<BarChart3 />} title="No reports available" /></Card> : (
        <div className="space-y-7">
          {GROUPS.map((g) => {
            const list = reports.filter((r) => r.group === g);
            if (!list.length) return null;
            return (
              <section key={g}>
                <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">{g}</h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {list.map((r) => (
                    <Link key={r.slug} href={`/reports/${r.slug}`} className="group">
                      <Card className="flex h-full items-start gap-3.5 p-4 transition-shadow group-hover:shadow-md">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700 [&>svg]:h-5 [&>svg]:w-5">{ICONS[r.slug] ?? <BarChart3 />}</div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[15px] font-semibold text-ink group-hover:text-brand-700">{r.title}<ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" /></div>
                          <p className="mt-0.5 text-[13px] text-muted">{r.description}</p>
                        </div>
                      </Card>
                    </Link>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
