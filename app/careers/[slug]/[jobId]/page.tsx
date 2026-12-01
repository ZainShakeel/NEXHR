import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, Building2, CalendarDays, Clock, MapPin, Users, Wallet } from "lucide-react";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/dates";
import { humanize, money } from "@/lib/format";
import { getCareersCompany, publicJobWhere } from "@/lib/recruitment/careers";
import { EMPLOYMENT_LABEL, WORK_MODE_LABEL } from "@/lib/recruitment/constants";
import { ApplyForm } from "@/components/recruitment/ApplyForm";
import { applyToJob } from "../../actions";

type Params = Promise<{ slug: string; jobId: string }>;

async function load(slug: string, jobId: string) {
  const company = await getCareersCompany(slug);
  if (!company) return null;
  const job = await db.jobOpening.findFirst({
    where: { id: jobId, ...publicJobWhere(company.id, company.timezone) },
    select: {
      id: true, title: true, description: true, requirements: true, employmentType: true, workMode: true, openings: true, salaryMin: true, salaryMax: true, showSalary: true, closingDate: true,
      department: { select: { name: true } }, branch: { select: { name: true, city: true } },
    },
  });
  return job ? { company, job } : null;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, jobId } = await params;
  const data = await load(slug, jobId);
  if (!data) return { title: "Careers" };
  return { title: { absolute: `${data.job.title} — Careers at ${data.company.name}` }, description: data.job.description.slice(0, 160) };
}

export default async function CareersJobPage({ params }: { params: Params }) {
  const { slug, jobId } = await params;
  const data = await load(slug, jobId);
  if (!data) notFound();
  const { company, job } = data;
  const cur = company.currency;
  const salary = !job.showSalary ? null
    : job.salaryMin && job.salaryMax ? `${money(job.salaryMin, cur)} – ${money(job.salaryMax, cur)} / month`
    : job.salaryMin ? `From ${money(job.salaryMin, cur)} / month` : job.salaryMax ? `Up to ${money(job.salaryMax, cur)} / month` : null;
  const location = job.branch ? [job.branch.name, job.branch.city].filter((x, i, a) => x && a.indexOf(x) === i).join(", ") : null;
  const requirements = (job.requirements ?? "").split(/\r?\n/).map((l) => l.replace(/^[-*•]\s*/, "").trim()).filter(Boolean);
  const paragraphs = job.description.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean);
  const facts = [
    location && { icon: <MapPin className="h-4 w-4" />, label: "Location", value: location },
    { icon: <Clock className="h-4 w-4" />, label: "Employment type", value: EMPLOYMENT_LABEL[job.employmentType] },
    { icon: <Building2 className="h-4 w-4" />, label: "Work mode", value: WORK_MODE_LABEL[job.workMode] ?? humanize(job.workMode) },
    salary && { icon: <Wallet className="h-4 w-4" />, label: "Salary", value: salary },
    job.openings > 1 && { icon: <Users className="h-4 w-4" />, label: "Openings", value: String(job.openings) },
    job.closingDate && { icon: <CalendarDays className="h-4 w-4" />, label: "Apply by", value: fmtDate(job.closingDate) },
  ].filter(Boolean) as { icon: React.ReactNode; label: string; value: string }[];

  return (
    <>
      <section className="relative overflow-hidden bg-brand-900 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_10%,rgba(51,165,119,0.5),transparent_55%)]" />
        <div className="relative mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
          <Link href={`/careers/${company.slug}`} className="inline-flex items-center gap-1.5 text-sm text-brand-200 hover:text-white"><ArrowLeft className="h-4 w-4" />All open positions</Link>
          <h1 className="mt-4 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{job.title}</h1>
          <p className="mt-2 text-[15px] text-brand-100">{[company.name, job.department?.name, location].filter(Boolean).join(" · ")}</p>
          <a href="#apply" className="mt-6 inline-flex h-11 items-center rounded-lg bg-white px-5 text-[15px] font-medium text-brand-800 shadow-sm hover:bg-brand-50">Apply for this job</a>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0 space-y-8">
          <section>
            <h2 className="mb-3 text-lg font-semibold tracking-tight text-ink">About the role</h2>
            <div className="space-y-4 text-[15px] leading-relaxed text-ink">{paragraphs.map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}</div>
          </section>
          {requirements.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold tracking-tight text-ink">What we are looking for</h2>
              <ul className="space-y-2 text-[15px] leading-relaxed text-ink">
                {requirements.map((r, i) => <li key={i} className="flex gap-3"><span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500" />{r}</li>)}
              </ul>
            </section>
          )}
          <section id="apply" className="scroll-mt-6 rounded-2xl border border-line bg-white p-5 shadow-card sm:p-7">
            <h2 className="text-lg font-semibold tracking-tight text-ink">Apply for {job.title}</h2>
            <p className="mb-5 mt-1 text-sm text-muted">Fill in your details and attach your resume. It only takes a couple of minutes.</p>
            <ApplyForm action={applyToJob.bind(null, company.slug, job.id)} jobTitle={job.title} companyName={company.name} currency={cur} backHref={`/careers/${company.slug}`} />
          </section>
        </div>

        <aside className="lg:order-last">
          <div className="rounded-2xl border border-line bg-white p-5 shadow-card lg:sticky lg:top-6">
            <h2 className="text-[15px] font-semibold text-ink">Job summary</h2>
            <dl className="mt-4 space-y-4">
              {facts.map((f) => (
                <div key={f.label} className="flex gap-3">
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">{f.icon}</span>
                  <div className="min-w-0"><dt className="text-xs text-muted">{f.label}</dt><dd className="text-sm font-medium text-ink">{f.value}</dd></div>
                </div>
              ))}
            </dl>
            <a href="#apply" className="mt-5 inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 text-sm font-medium text-white shadow-sm hover:bg-brand-700">Apply now</a>
          </div>
        </aside>
      </div>
    </>
  );
}
