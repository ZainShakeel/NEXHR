import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/permissions";
import { dayOf, fmtDate } from "@/lib/dates";
import { fullName, humanize, money } from "@/lib/format";
import { savedSettlementOf } from "@/lib/offboarding/settlement";
import { buttonClass, EmptyState, PageHeader, Section } from "@/components/ui";
import { PrintButton } from "@/components/ui/client";

export const metadata = { title: "Settlement statement" };

/** Printable full & final settlement statement (finalized settlements only). */
export default async function SettlementStatementPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireAdmin();
  const { id } = await params;
  const sep = await db.separation.findFirst({
    where: { id, companyId: s.companyId },
    include: { employee: { include: { designation: { select: { title: true } }, department: { select: { name: true } } } } },
  });
  if (!sep) notFound();
  const data = sep.settledAt ? savedSettlementOf(sep.settlement) : null;
  const back = { href: `/offboarding/${sep.id}`, label: "Separation" };
  if (!data) {
    return (
      <>
        <PageHeader back={back} title="Settlement statement" />
        <Section><EmptyState title="The settlement has not been finalized" description="Finalize the settlement on the separation page to generate the statement."
          action={<Link href={back.href} className={buttonClass("outline")}>Back to separation</Link>} /></Section>
      </>
    );
  }
  const company = await db.company.findUnique({ where: { id: s.companyId }, select: { name: true, address: true, city: true, phone: true, email: true, logoUrl: true } });
  const emp = sep.employee;
  const cur = s.company.currency;
  const tz = s.company.timezone;
  const additions = data.lines.filter((l) => l.kind === "EARNING");
  const deductions = data.lines.filter((l) => l.kind === "DEDUCTION");
  const info: [string, string][] = [
    ["Employee", fullName(emp)], ["Employee code", emp.code],
    ["Designation", emp.designation?.title ?? "—"], ["Department", emp.department?.name ?? "—"],
    ["Date of joining", fmtDate(emp.joinDate)], ["Last working day", fmtDate(sep.lastWorkingDay)],
    ["Separation type", humanize(sep.type)], ["Notice date", fmtDate(sep.noticeDate)],
    ["Monthly gross salary", money(data.gross, cur)], ["Basic salary", money(data.basic, cur)],
  ];
  const block = (title: string, lines: typeof data.lines, total: number) => (
    <div>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h3>
      <table className="w-full border-collapse text-sm">
        <tbody>
          {lines.length === 0 && <tr><td className="border-b border-line py-2 text-muted">None</td><td className="border-b border-line" /></tr>}
          {lines.map((l) => (
            <tr key={l.key} className="align-top">
              <td className="border-b border-line py-2 pr-4">
                <div className="text-ink">{l.label}</div>
                {l.detail && <div className="text-xs text-muted">{l.detail}</div>}
              </td>
              <td className="whitespace-nowrap border-b border-line py-2 text-right tabular-nums text-ink">{money(l.amount, cur)}</td>
            </tr>
          ))}
          <tr><td className="py-2 font-semibold text-ink">Total {title.toLowerCase()}</td><td className="whitespace-nowrap py-2 text-right font-semibold tabular-nums text-ink">{money(total, cur)}</td></tr>
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <PageHeader back={back} title="Settlement statement" description={`${fullName(emp)} · finalized ${fmtDate(dayOf(sep.settledAt!, tz))}`} actions={<PrintButton />} />
      <div className="print-area mx-auto max-w-3xl rounded-xl border border-line bg-white p-6 shadow-card sm:p-10">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
          <div className="flex items-center gap-3">
            {company?.logoUrl && <img src={company.logoUrl} alt="" className="h-12 w-12 rounded-lg object-contain" />}
            <div>
              <div className="text-lg font-semibold text-ink">{company?.name ?? s.company.name}</div>
              <div className="text-xs text-muted">{[company?.address, company?.city].filter(Boolean).join(", ")}</div>
              <div className="text-xs text-muted">{[company?.phone, company?.email].filter(Boolean).join(" · ")}</div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-base font-semibold text-ink">Full &amp; Final Settlement</div>
            <div className="text-xs text-muted">Date: {fmtDate(dayOf(sep.settledAt!, tz))}</div>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-x-8 gap-y-2 border-b border-line py-5 text-sm sm:grid-cols-2">
          {info.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted">{k}</dt><dd className="text-right font-medium text-ink">{v}</dd></div>)}
        </dl>

        <div className="grid gap-8 py-6 sm:grid-cols-2">
          {block("Additions", additions, data.additions)}
          {block("Deductions", deductions, data.deductions)}
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg bg-brand-50 px-5 py-4">
          <div className="text-sm font-semibold text-brand-900">{data.net < 0 ? "Net amount recoverable from employee" : "Net amount payable to employee"}</div>
          <div className="text-xl font-semibold tabular-nums text-brand-900">{money(Math.abs(data.net), cur)}</div>
        </div>
        {data.notes.length > 0 && <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-muted">{data.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}

        <p className="mt-6 text-xs leading-relaxed text-muted">
          I, {fullName(emp)}, confirm that the amount stated above is the full and final settlement of all my dues with {company?.name ?? s.company.name}, and that I have no further claim against the company.
        </p>
        <div className="mt-14 grid grid-cols-2 gap-10 text-sm">
          <div className="border-t border-ink/40 pt-2 text-muted">Employee signature &amp; date</div>
          <div className="border-t border-ink/40 pt-2 text-muted">Authorised signatory, {company?.name ?? s.company.name}</div>
        </div>
      </div>
    </>
  );
}
