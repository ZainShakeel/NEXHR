import { db } from "@/lib/db";
import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { today, ymd } from "@/lib/dates";
import { csvResponse, fullName, humanize, toCsv } from "@/lib/format";
import { directoryWhere } from "@/lib/people/queries";

/** Admin-only CSV export of the employee directory; honours the directory filters (q, department, branch, status, type). */
export async function GET(req: Request) {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const q = new URL(req.url).searchParams;
  const pick = (k: string) => q.get(k) ?? undefined;
  const where = directoryWhere(s.companyId, { q: pick("q"), department: pick("department"), branch: pick("branch"), status: pick("status"), type: pick("type") });
  const rows = await db.employee.findMany({
    where, orderBy: { code: "asc" },
    include: {
      department: { select: { name: true } }, designation: { select: { title: true } }, branch: { select: { name: true } }, shift: { select: { name: true } },
      manager: { select: { firstName: true, lastName: true, code: true } },
    },
  });
  const headers = [
    "Code", "First name", "Last name", "Work e-mail", "Phone", "Department", "Designation", "Branch", "Shift", "Manager", "Manager code",
    "Employment type", "Work mode", "Status", "Join date", "Probation end", "Confirmation date", "Contract end", "Exit date",
    "Gender", "Date of birth", "CNIC", "Father's name", "Marital status", "Blood group", "Personal e-mail", "Address", "City",
    "Payment mode", "Bank name", "Account title", "Account number", "IBAN",
  ];
  const data = rows.map((e) => [
    e.code, e.firstName, e.lastName, e.email, e.phone, e.department?.name, e.designation?.title, e.branch?.name, e.shift?.name,
    e.manager ? fullName(e.manager) : "", e.manager?.code, humanize(e.employmentType), humanize(e.workMode), humanize(e.status),
    ymd(e.joinDate), ymd(e.probationEndDate), ymd(e.confirmationDate), ymd(e.contractEndDate), ymd(e.exitDate),
    e.gender, ymd(e.dateOfBirth), e.cnic, e.fatherName, e.maritalStatus, e.bloodGroup, e.personalEmail, e.address, e.city,
    humanize(e.paymentMode), e.bankName, e.accountTitle, e.accountNumber, e.iban,
  ]);
  return csvResponse(`employees-${ymd(today(s.company.timezone))}.csv`, toCsv(headers, data));
}
