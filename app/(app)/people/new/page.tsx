import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { today, ymd } from "@/lib/dates";
import { PageHeader } from "@/components/ui";
import { NewEmployeeForm } from "@/components/people/NewEmployeeForm";
import { loadOrgOptions } from "@/lib/people/queries";
import { createEmployeeAction } from "../actions";

export const metadata = { title: "Add employee" };

export default async function NewEmployeePage() {
  const s = await requireAdmin();
  const [options, settings] = await Promise.all([
    loadOrgOptions(s.companyId),
    db.companySettings.findUnique({ where: { companyId: s.companyId }, select: { probationMonths: true } }),
  ]);
  return (
    <>
      <PageHeader title="Add employee" description="Creates the profile and login, and sets up leave, salary and onboarding automatically." back={{ href: "/people", label: "Employees" }} />
      <NewEmployeeForm action={createEmployeeAction} options={options} today={ymd(today(s.company.timezone))} currency={s.company.currency} probationMonths={settings?.probationMonths ?? 3} />
    </>
  );
}
