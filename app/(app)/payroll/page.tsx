import { Banknote } from "lucide-react";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { Card, EmptyState, LinkButton, PageHeader, Tabs } from "@/components/ui";
import { MyPayslipsTab } from "@/components/payroll/MyPayslipsTab";
import { RunsTab } from "@/components/payroll/RunsTab";
import { SalariesTab } from "@/components/payroll/SalariesTab";
import { AdjustmentsTab } from "@/components/payroll/AdjustmentsTab";

export const metadata = { title: "Payroll" };

export default async function PayrollPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const admin = isAdmin(s);
  const tabs = [
    ...(admin ? [{ key: "runs", label: "Payroll runs" }] : []),
    ...(s.employeeId ? [{ key: "mine", label: "My payslips" }] : []),
    ...(admin ? [{ key: "salaries", label: "Salaries" }, { key: "adjustments", label: "Adjustments" }] : []),
  ];
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0]?.key;

  return (
    <>
      <PageHeader title="Payroll" description={admin ? "Run monthly payroll, manage salaries and one-off adjustments" : "Your payslips and salary"}
        actions={admin && <LinkButton href="/settings/payroll" variant="outline">Payroll settings</LinkButton>} />
      {tabs.length > 1 && <Tabs base="/payroll" active={tab!} tabs={tabs} />}
      {!tab && <Card><EmptyState icon={<Banknote />} title="No payroll profile" description="Your account is not linked to an employee profile, so there are no payslips to show." /></Card>}
      {tab === "mine" && <MyPayslipsTab s={s} />}
      {tab === "runs" && <RunsTab s={s} />}
      {tab === "salaries" && <SalariesTab s={s} sp={sp} />}
      {tab === "adjustments" && <AdjustmentsTab s={s} sp={sp} />}
    </>
  );
}
