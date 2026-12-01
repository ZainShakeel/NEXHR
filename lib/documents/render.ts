import { db } from "@/lib/db";
import { UserError } from "@/lib/action";
import { fmtDate, today } from "@/lib/dates";
import { fullName, money } from "@/lib/format";

const LONG: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
const EMPLOYMENT: Record<string, string> = { FULL_TIME: "full-time", PART_TIME: "part-time", CONTRACT: "contract", INTERN: "internship" };

/** Postal address of a company on one line. */
export const companyAddress = (c: { address: string | null; city: string | null; country: string | null }) =>
  [c.address, c.city, c.country].map((x) => x?.trim()).filter(Boolean).join(", ");

/**
 * Replaces the {{placeholders}} of a letter template with the employee's and company's data.
 * Tenant-safe: the employee must belong to `companyId`. Unknown placeholders are left untouched so they are easy to spot.
 * Returns the rendered text and the placeholders that had no data (rendered as a blank line to fill in).
 */
export async function renderLetter(companyId: string, employeeId: string, template: string): Promise<{ body: string; missing: string[] }> {
  const [employee, company] = await Promise.all([
    db.employee.findFirst({
      where: { id: employeeId, companyId },
      include: {
        designation: { select: { title: true } },
        department: { select: { name: true } },
        salaryStructures: { where: { isCurrent: true }, orderBy: { effectiveFrom: "desc" }, take: 1, select: { gross: true } },
      },
    }),
    db.company.findUnique({ where: { id: companyId }, select: { name: true, address: true, city: true, country: true, timezone: true, currency: true } }),
  ]);
  if (!employee || !company) throw new UserError("Employee not found.");
  const gross = employee.salaryStructures[0]?.gross;
  const date = (d: Date | null) => (d ? fmtDate(d, LONG) : null);
  const values: Record<string, string | null> = {
    "employee.name": fullName(employee),
    "employee.firstName": employee.firstName,
    "employee.code": employee.code,
    "employee.designation": employee.designation?.title ?? null,
    "employee.department": employee.department?.name ?? null,
    "employee.joinDate": date(employee.joinDate),
    "employee.exitDate": date(employee.exitDate),
    "employee.confirmationDate": date(employee.confirmationDate),
    "employee.cnic": employee.cnic?.trim() || null,
    "employee.employmentType": EMPLOYMENT[employee.employmentType] ?? employee.employmentType.toLowerCase(),
    "employee.grossSalary": gross != null ? money(gross, company.currency) : null,
    "company.name": company.name,
    "company.address": companyAddress(company) || null,
    today: fmtDate(today(company.timezone), LONG),
  };
  const missing = new Set<string>();
  const body = template.replace(/\{\{\s*([A-Za-z.]+)\s*\}\}/g, (whole, key: string) => {
    if (!(key in values)) return whole;
    const v = values[key];
    if (v == null) { missing.add(key); return "__________"; }
    return v;
  });
  return { body, missing: [...missing] };
}
