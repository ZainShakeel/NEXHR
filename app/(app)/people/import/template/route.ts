import { getSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { csvResponse, toCsv } from "@/lib/format";
import { IMPORT_COLUMNS } from "@/lib/people/constants";

/** Downloadable CSV template for the bulk employee import (admin only). */
export async function GET() {
  const s = await getSession();
  if (!s) return new Response("Unauthorized", { status: 401 });
  if (!isAdmin(s)) return new Response("Forbidden", { status: 403 });
  const sample: Record<(typeof IMPORT_COLUMNS)[number], string> = {
    first_name: "Ayesha", last_name: "Khan", email: "ayesha.khan@example.com", join_date: "2026-01-15", department: "Engineering", designation: "Software Engineer",
    branch: "", manager_email: "", employment_type: "FULL_TIME", basic_salary: "120000", confirmed: "no", phone: "+92 300 1234567", gender: "Female",
    date_of_birth: "1996-04-21", cnic: "35202-1234567-1", father_name: "Imran Khan", personal_email: "", address: "House 12, Street 4, Gulberg", city: "Lahore",
  };
  return csvResponse("employee-import-template.csv", toCsv([...IMPORT_COLUMNS], [IMPORT_COLUMNS.map((c) => sample[c])]));
}
