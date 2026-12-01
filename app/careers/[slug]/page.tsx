import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Briefcase, Building2, Clock, MapPin, Search, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/dates";
import { humanize, money } from "@/lib/format";
import { getCareersCompany, publicJobWhere } from "@/lib/recruitment/careers";
import { EMPLOYMENT_LABEL, WORK_MODE_LABEL } from "@/lib/recruitment/constants";
import { Button, buttonClass } from "@/components/ui";
import { AutoSubmitSelect } from "@/components/ui/client";

function salaryText(min: number | null, max: number | null, currency: string) {
  if (min && max) return `${money(min, currency)} – ${money(max, currency)} / month`;
  if (min) return `From ${money(min, currency)} / month`;
  if (max) return `Up to ${money(max, currency)} / month`;
  return null;
}

export default async function CareersPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const company = await getCareersCompany((await params).slug);
  if (!company) notFound();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80);
  const base = publicJobWhere(company.id, company.timezone);

  const all = await db.jobOpening.findMany({
    where: base, orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
    select: {
      id: true, title: true, description: true, employmentType: true, workMode: true, openings: true, salaryMin: true, salaryMax: true, showSalary: true, closingDate: true,
      department: { select: { id: true, name: true } }, branch: { select: { name: true, city: true } },
    },
  });
  const departments = [...new Map(all.filter((j) => j.department).map((j) => [j.department!.id, j.department!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const dept = departments.some(([id]) => id === sp.dept) ? sp.dept : undefined;
  const needle = q.toLowerCase();
  const jobs = all.filter((j) => (!dept || j.department?.id === dept) && (!needle || j.title.toLowerCase().includes(needle) || j.description.toLowerCase().includes(needle) || (j.department?.name.toLowerCase().includes(needle) ?? false)));
  const where = [company.city, company.country].filter(Boolean).join(", ");
  const filtered = Boolean(q || dept);

  return (
    <>
      <section className="relative overflow-hidden bg-brand-900 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_10%,rgba(51,165,119,0.5),transparent_55%)]" />
        <div className="relative mx-auto w-full max-w-5xl px-4 py-14 sm:px-6 sm:py-20">
          <p className="text-sm font-medium uppercase tracking-wider text-brand-200">Careers at {company.name}</p>
          <h1 className="mt-3 max-w-2xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">Do the best work of your career with us.</h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-brand-100">
            {company.name}{company.industry ? ` is a ${company.industry.toLowerCase()} company` : " is growing"}{where ? ` based in ${where}` : ""}. We are looking for talented, curious people who want to grow with us.
            Browse our open positions below and apply in a few minutes — no account needed.
          </p>
          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-brand-100">
            <span className="inline-flex items-center gap-2"><Briefcase className="h-4 w-4" />{all.length} open position{all.length === 1 ? "" : "s"}</span>
            {where && <span className="inline-flex items-center gap-2"><MapPin className="h-4 w-4" />{where}</span>}
            {company.industry && <span className="inline-flex items-center gap-2"><Building2 className="h-4 w-4" />{company.industry}</span>}
          </div>
        </div>
      </section>

      <section id="jobs" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-ink">Open positions</h2>
            <p className="text-sm text-muted">{filtered ? `${jobs.length} of ${all.length} position${all.length === 1 ? "" : "s"} shown` : "Find the role that fits you."}</p>
          </div>
          {all.length > 0 && (
            <form method="get" className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input name="q" defaultValue={q} placeholder="Search jobs" aria-label="Search jobs"
                  className="h-9 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm text-ink placeholder:text-muted/70 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20" />
              </div>
              {departments.length > 0 && (
                <AutoSubmitSelect name="dept" defaultValue={dept ?? ""} aria-label="Department">
                  <option value="">All departments</option>
                  {departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </AutoSubmitSelect>
              )}
              <Button type="submit" variant="outline">Search</Button>
              {filtered && <Link href={`/careers/${company.slug}#jobs`} className={buttonClass("ghost")}>Clear</Link>}
            </form>
          )}
        </div>

        {jobs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-white px-6 py-16 text-center">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-brand-50 text-brand-600"><Briefcase className="h-6 w-6" /></div>
            <h3 className="text-[15px] font-semibold text-ink">{filtered ? "No positions match your search" : "No open positions right now"}</h3>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted">{filtered ? "Try a different keyword or department." : `${company.name} is not hiring at the moment. Please check back soon.`}</p>
            {filtered && <Link href={`/careers/${company.slug}#jobs`} className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">Show all positions</Link>}
          </div>
        ) : (
          <ul className="space-y-3">
            {jobs.map((j) => {
              const salary = j.showSalary ? salaryText(j.salaryMin, j.salaryMax, company.currency) : null;
              const location = j.branch ? j.branch.city || j.branch.name : null;
              return (
                <li key={j.id}>
                  <Link href={`/careers/${company.slug}/${j.id}`} className="group flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-white p-5 shadow-card transition hover:border-brand-300 hover:shadow-md">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-ink group-hover:text-brand-700">{j.title}</h3>
                        {j.department && <span className="rounded-full bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">{j.department.name}</span>}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted">
                        {location && <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{location}</span>}
                        <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{EMPLOYMENT_LABEL[j.employmentType]}</span>
                        <span className="inline-flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" />{WORK_MODE_LABEL[j.workMode] ?? humanize(j.workMode)}</span>
                        {salary && <span className="inline-flex items-center gap-1.5"><Wallet className="h-3.5 w-3.5" />{salary}</span>}
                      </div>
                      {j.closingDate && <div className="mt-1.5 text-xs text-muted">Apply by {fmtDate(j.closingDate)}</div>}
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700">View and apply<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </>
  );
}
