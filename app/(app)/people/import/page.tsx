import { Download } from "lucide-react";
import { requireAdmin } from "@/lib/permissions";
import { PageHeader, Section, buttonClass } from "@/components/ui";
import { ImportForm } from "@/components/people/ImportForm";
import { EMPLOYMENT_TYPES, IMPORT_COLUMNS, IMPORT_REQUIRED } from "@/lib/people/constants";
import { importEmployees } from "../actions";

export const metadata = { title: "Import employees" };

const NOTES: Record<string, string> = {
  email: "Work e-mail - becomes the sign-in. Must be unique.",
  join_date: "YYYY-MM-DD, e.g. 2026-01-15.",
  department: "Matched by name; created automatically when it does not exist.",
  designation: "Matched by title; created automatically when it does not exist.",
  branch: "Must match an existing branch name (or leave empty).",
  manager_email: "Work e-mail of an existing employee or of another row in this file.",
  employment_type: `${EMPLOYMENT_TYPES.join(", ")} (default FULL_TIME).`,
  basic_salary: "Monthly basic salary; creates the salary structure with default allowances.",
  confirmed: "yes = skip probation.",
  gender: "Male, Female or Other.",
  date_of_birth: "YYYY-MM-DD.",
  cnic: "13 digits, dashes optional.",
};

export default async function ImportPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Import employees" description="Add many employees at once from a CSV file." back={{ href: "/people", label: "Employees" }}
        actions={<a href="/people/import/template" download className={buttonClass("outline")}><Download className="h-4 w-4" />Download template</a>} />
      <div className="space-y-5">
        <Section title="How it works">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-ink">
            <li>Download the template and fill one row per employee (keep the header row).</li>
            <li>Upload the file. Each row is checked; rows with problems are skipped and listed with the reason.</li>
            <li>Imported employees get an employee code, a login, leave balances and (when a salary is given) a salary structure. No welcome e-mails are sent - people can use &quot;Forgot password&quot; on the sign-in page to set their password.</li>
          </ol>
          <div className="mt-4 overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-canvas/60 text-xs uppercase tracking-wide text-muted"><tr><th className="px-3 py-2 font-medium">Column</th><th className="px-3 py-2 font-medium">Required</th><th className="px-3 py-2 font-medium">Notes</th></tr></thead>
              <tbody className="divide-y divide-line">
                {IMPORT_COLUMNS.map((c) => (
                  <tr key={c}>
                    <td className="px-3 py-1.5 font-mono text-ink">{c}</td>
                    <td className="px-3 py-1.5">{(IMPORT_REQUIRED as readonly string[]).includes(c) ? "Yes" : "No"}</td>
                    <td className="px-3 py-1.5 text-muted">{NOTES[c] ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
        <ImportForm action={importEmployees} />
      </div>
    </>
  );
}
