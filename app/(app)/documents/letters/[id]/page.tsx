import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isAdmin } from "@/lib/permissions";
import { dayOf, fmtDate } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { companyAddress } from "@/lib/documents/render";
import { PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/ui/client";

export const metadata = { title: "Letter" };

export default async function LetterPage({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireSession();
  const { id } = await params;
  const admin = isAdmin(s);
  const letter = await db.letter.findFirst({
    where: { id, companyId: s.companyId },
    include: { employee: { select: { id: true, firstName: true, lastName: true, code: true } } },
  });
  if (!letter) notFound();
  const mine = !!s.employeeId && letter.employeeId === s.employeeId;
  if (!mine && !admin) notFound();

  const company = await db.company.findUnique({
    where: { id: s.companyId },
    select: { name: true, logoUrl: true, address: true, city: true, country: true, phone: true, email: true, website: true },
  });
  if (!company) notFound();
  const tz = s.company.timezone;
  const issuedOn = fmtDate(dayOf(letter.issuedAt, tz), { day: "numeric", month: "long", year: "numeric" });
  const address = companyAddress(company);
  const contact = [company.phone, company.email, company.website].filter(Boolean).join("  ·  ");
  const ref = `${letter.employee.code}/${letter.issuedAt.getUTCFullYear()}/${letter.id.slice(-5).toUpperCase()}`;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={letter.title}
        description={`Issued to ${fullName(letter.employee)} (${letter.employee.code}) on ${issuedOn}${letter.issuedByName ? ` by ${letter.issuedByName}` : ""}`}
        back={admin && !mine ? { href: "/documents?tab=letters", label: "Letters" } : { href: "/documents?tab=mine", label: "My letters" }}
        actions={<PrintButton />}
      />

      <article className="print-area rounded-xl border border-line bg-white px-6 py-8 shadow-card sm:px-12 sm:py-12 print:px-2 print:py-0">
        <header className="flex items-center justify-between gap-6 border-b-2 border-brand-600 pb-5">
          <div className="flex min-w-0 items-center gap-4">
            {company.logoUrl && <img src={company.logoUrl} alt="" className="h-14 w-auto max-w-[140px] shrink-0 object-contain" />}
            <div className="min-w-0">
              <div className="text-xl font-semibold tracking-tight text-ink">{company.name}</div>
              {address && <div className="mt-0.5 text-[13px] text-muted">{address}</div>}
              {contact && <div className="text-[13px] text-muted">{contact}</div>}
            </div>
          </div>
        </header>

        <div className="mt-6 flex flex-wrap items-baseline justify-between gap-2 text-[13px] text-muted">
          <span>Ref: {ref}</span>
          <span>Date: {issuedOn}</span>
        </div>

        <div className="mt-8 whitespace-pre-wrap break-words text-[15px] leading-7 text-ink">{letter.body}</div>

        <footer className="mt-16">
          <div className="w-56 border-t border-slate-400 pt-2">
            <div className="text-sm font-medium text-ink">Authorised signatory</div>
            <div className="text-[13px] text-muted">{company.name}</div>
          </div>
          <p className="mt-10 border-t border-line pt-3 text-[11px] text-muted">
            Issued{letter.issuedByName ? ` by ${letter.issuedByName}` : ""} on {issuedOn} for {fullName(letter.employee)} (Employee ID {letter.employee.code}). Reference {ref}.
          </p>
        </footer>
      </article>
    </div>
  );
}
