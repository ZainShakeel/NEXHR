import { ExternalLink } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { appUrl } from "@/lib/notify";
import { MONTHS } from "@/lib/dates";
import { Avatar, Checkbox, Field, FormGrid, Input, PageHeader, Section, Select, Textarea, buttonClass } from "@/components/ui";
import { ActionForm } from "@/components/ui/client";
import { saveCompanyProfile, saveOrgDefaults } from "./actions";

export const metadata = { title: "Company profile" };

const TIMEZONES = [
  "Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Asia/Qatar", "Asia/Kuwait", "Asia/Bahrain", "Asia/Muscat", "Asia/Kabul", "Asia/Tehran", "Asia/Kolkata", "Asia/Dhaka", "Asia/Colombo", "Asia/Kathmandu",
  "Asia/Singapore", "Asia/Kuala_Lumpur", "Asia/Jakarta", "Asia/Bangkok", "Asia/Hong_Kong", "Asia/Shanghai", "Asia/Tokyo", "Asia/Istanbul", "Europe/London", "Europe/Dublin", "Europe/Paris", "Europe/Berlin",
  "Europe/Amsterdam", "Europe/Madrid", "Europe/Rome", "Europe/Stockholm", "Africa/Cairo", "Africa/Lagos", "Africa/Nairobi", "Africa/Johannesburg", "America/New_York", "America/Chicago", "America/Denver",
  "America/Los_Angeles", "America/Toronto", "America/Vancouver", "America/Sao_Paulo", "Australia/Perth", "Australia/Sydney", "Pacific/Auckland", "UTC",
];
const CURRENCIES = ["PKR", "USD", "AED", "SAR", "QAR", "KWD", "BHD", "OMR", "GBP", "EUR", "INR", "BDT", "LKR", "MYR", "SGD", "CAD", "AUD"];
const SIZES = ["1-10", "11-50", "51-200", "201-500", "500+"];
const INDUSTRIES = ["Information Technology", "Software & Services", "Manufacturing", "Textile", "Retail & E-commerce", "Healthcare", "Education", "Financial Services", "Construction & Real Estate", "Logistics", "Hospitality", "Media & Marketing", "Non-profit", "Other"];
const withCurrent = (list: string[], current: string | null) => (current && !list.includes(current) ? [current, ...list] : list);

export default async function CompanySettingsPage() {
  const s = await requireAdmin();
  const [company, settings] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: s.companyId } }),
    db.companySettings.findUnique({ where: { companyId: s.companyId } }),
  ]);
  const careers = appUrl(`/careers/${company.slug}`);
  return (
    <div className="space-y-5">
      <PageHeader title="Company profile" description="How your company appears across NexHR, on payslips, letters and the careers page." />

      <Section title="Profile">
        <ActionForm action={saveCompanyProfile} submitLabel="Save profile" resetOnSuccess={false}>
          <div className="flex flex-wrap items-center gap-4 rounded-lg border border-line bg-canvas/50 p-4">
            <Avatar name={company.name} src={company.logoUrl} size={64} className="rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <Field label="Logo" hint="PNG, JPG or SVG, up to 5 MB. Shown in the sidebar, on payslips and on the careers page.">
                <Input type="file" name="logo" accept="image/*" />
              </Field>
              {company.logoUrl && <Checkbox name="removeLogo" label="Remove the current logo" />}
            </div>
          </div>
          <FormGrid cols={2}>
            <Field label="Company name" required><Input name="name" defaultValue={company.name} required maxLength={120} /></Field>
            <Field label="Industry"><Select name="industry" defaultValue={company.industry ?? ""}><option value="">Select…</option>{withCurrent(INDUSTRIES, company.industry).map((i) => <option key={i}>{i}</option>)}</Select></Field>
            <Field label="Company size"><Select name="size" defaultValue={company.size ?? ""}><option value="">Select…</option>{withCurrent(SIZES, company.size).map((i) => <option key={i} value={i}>{i} employees</option>)}</Select></Field>
            <Field label="NTN" hint="National Tax Number, printed on payslips and tax reports."><Input name="ntn" defaultValue={company.ntn ?? ""} maxLength={40} /></Field>
            <Field label="Phone"><Input name="phone" defaultValue={company.phone ?? ""} maxLength={40} /></Field>
            <Field label="E-mail"><Input type="email" name="email" defaultValue={company.email ?? ""} maxLength={120} /></Field>
            <Field label="Website"><Input name="website" defaultValue={company.website ?? ""} placeholder="https://" maxLength={160} /></Field>
            <Field label="City"><Input name="city" defaultValue={company.city ?? ""} maxLength={80} /></Field>
            <Field label="Country"><Input name="country" defaultValue={company.country} maxLength={80} /></Field>
            <Field label="Timezone" required hint="Used for attendance, deadlines and every time shown in the app.">
              <Select name="timezone" defaultValue={company.timezone}>{withCurrent(TIMEZONES, company.timezone).map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}</Select>
            </Field>
            <Field label="Currency" required hint="Used for salaries, payroll, loans and expenses.">
              <Select name="currency" defaultValue={company.currency}>{withCurrent(CURRENCIES, company.currency).map((c) => <option key={c}>{c}</option>)}</Select>
            </Field>
          </FormGrid>
          <Field label="Address"><Textarea name="address" defaultValue={company.address ?? ""} rows={2} maxLength={300} /></Field>
        </ActionForm>
      </Section>

      <Section title="Organisation defaults" description="Applied automatically when a new employee is added.">
        <ActionForm action={saveOrgDefaults} submitLabel="Save defaults" resetOnSuccess={false}>
          <FormGrid cols={3}>
            <Field label="Employee code prefix" hint={`Next code: ${settings?.employeeCodePrefix ?? "EMP-"}${String(settings?.employeeCodeNext ?? 1).padStart(4, "0")}`}><Input name="employeeCodePrefix" defaultValue={settings?.employeeCodePrefix ?? "EMP-"} maxLength={12} /></Field>
            <Field label="Next employee number" required><Input type="number" name="employeeCodeNext" defaultValue={settings?.employeeCodeNext ?? 1} min={1} step={1} required /></Field>
            <Field label="Probation period (months)" required><Input type="number" name="probationMonths" defaultValue={settings?.probationMonths ?? 3} min={0} max={24} step={1} required /></Field>
            <Field label="Notice period (days)" required><Input type="number" name="noticePeriodDays" defaultValue={settings?.noticePeriodDays ?? 30} min={0} max={365} step={1} required /></Field>
            <Field label="Fiscal year starts in" required hint="Drives income-tax calculations and the tax register.">
              <Select name="fiscalYearStartMonth" defaultValue={settings?.fiscalYearStartMonth ?? 7}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</Select>
            </Field>
          </FormGrid>
        </ActionForm>
      </Section>

      <Section title="Public careers page" description="Share this link in job posts. Open job openings are listed there and candidates can apply online.">
        <div className="flex flex-wrap items-center gap-3">
          <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-canvas px-3 py-2 text-[13px] text-ink">{careers}</code>
          <a href={`/careers/${company.slug}`} target="_blank" rel="noreferrer" className={buttonClass("outline")}><ExternalLink className="h-4 w-4" />Open careers page</a>
        </div>
      </Section>
    </div>
  );
}
