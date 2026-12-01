import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BellRing, CalendarClock, Check, ClipboardCheck, RefreshCw, Rocket, Settings2, UserPlus } from "lucide-react";
import { DashboardMock } from "@/components/marketing/DashboardMock";
import { AUTOMATIONS, FAQS, MODULES } from "@/components/marketing/content";
import { Container, CtaBand, Faq, PrimaryCta, SecondaryCta, SectionHeading } from "@/components/marketing/parts";
import { getPublicPlans } from "@/lib/platform/public-plans";
import { num } from "@/lib/format";

export const revalidate = 300;

export const metadata: Metadata = {
  title: { absolute: "NexHR — HR, attendance and payroll software for Pakistani companies" },
  description: "NexHR brings employee records, geofenced attendance, leave, PKR payroll with tax slabs, EOBI and provident fund, recruitment and performance into one workspace. Free for 14 days.",
};

const FACTS = [
  { value: "12", label: "modules in one workspace" },
  { value: "PKR", label: "payroll with tax slabs, EOBI and PF" },
  { value: "14 days", label: "free trial, no card required" },
  { value: "4 roles", label: "owner, HR admin, manager, employee" },
];
const STEPS = [
  { icon: UserPlus, title: "Create your workspace", text: "Sign up with your company name and work e-mail. Leave types, salary components, tax slabs and checklists are set up for you." },
  { icon: Settings2, title: "Add your people and policies", text: "Add employees, branches and shifts, then adjust weekends, grace minutes, leave quotas and payroll rules to match how you work." },
  { icon: Rocket, title: "Run your month", text: "Your team checks in and applies for leave, managers approve, and payroll is drafted from the real attendance for you to review and pay." },
];
const AUTOMATION_ICONS = [ClipboardCheck, RefreshCw, CalendarClock, BellRing];

export default async function HomePage() {
  const plans = await getPublicPlans();
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(208,238,223,0.9),transparent_70%)]" />
        <Container className="grid items-center gap-12 pb-16 pt-14 sm:pt-20 lg:grid-cols-[1fr_1.05fr] lg:pb-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white px-3 py-1 text-sm font-medium text-brand-800">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" aria-hidden />Built for growing companies in Pakistan
            </p>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.1] tracking-tight text-ink sm:text-5xl lg:text-[56px]">
              HR, attendance and payroll, <span className="text-brand-600">finally in one place</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
              NexHR keeps employee records, geofenced attendance, leave and PKR payroll together, so the month closes from real data instead of spreadsheets.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <PrimaryCta />
              <SecondaryCta href="/features">See all features</SecondaryCta>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
              {["14-day free trial", "No card required", "Set up in minutes"].map((t) => (
                <li key={t} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-brand-600" aria-hidden />{t}</li>
              ))}
            </ul>
          </div>
          <DashboardMock />
        </Container>
      </section>

      {/* Product facts */}
      <section aria-label="Product facts" className="border-y border-line bg-canvas">
        <Container>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-8 py-10 lg:grid-cols-4">
            {FACTS.map((f) => (
              <li key={f.label} className="text-center">
                <span className="block text-3xl font-semibold tracking-tight text-brand-700">{f.value}</span>
                <span className="mt-1 block text-sm text-muted">{f.label}</span>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* Modules */}
      <section aria-labelledby="modules-title" className="py-20">
        <Container>
          <SectionHeading eyebrow="Everything HR needs" title={<span id="modules-title">Twelve modules that share one employee record</span>} text="No add-ons to stitch together. Attendance feeds leave, leave feeds payroll, and every module knows who reports to whom." />
          <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <li key={m.id}>
                <Link href={`/features#${m.id}`} className="group flex h-full flex-col rounded-2xl border border-line bg-white p-6 shadow-card transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lg">
                  <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700 transition-colors group-hover:bg-brand-600 group-hover:text-white"><m.icon className="h-5 w-5" aria-hidden /></span>
                  <h3 className="mt-4 text-lg font-semibold text-ink">{m.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{m.short}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* How it works */}
      <section aria-labelledby="how-title" className="bg-canvas py-20">
        <Container>
          <SectionHeading eyebrow="How it works" title={<span id="how-title">From sign-up to payroll in three steps</span>} />
          <ol className="mt-12 grid gap-6 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative rounded-2xl border border-line bg-white p-7">
                <span className="absolute right-6 top-5 text-5xl font-semibold leading-none text-brand-100" aria-hidden>{i + 1}</span>
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-600 text-white"><s.icon className="h-5 w-5" aria-hidden /></span>
                <h3 className="mt-5 text-lg font-semibold text-ink"><span className="sr-only">Step {i + 1}: </span>{s.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* Automation */}
      <section aria-labelledby="auto-title" className="py-20">
        <Container className="grid items-start gap-12 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="lg:sticky lg:top-24">
            <SectionHeading align="left" eyebrow="Automation" title={<span id="auto-title">The routine work happens on its own</span>} text="Scheduled jobs run for your workspace every day. You can see each job, when it last ran and run it yourself from Settings." />
            <Link href="/features#reports" className="mt-6 inline-flex items-center gap-1.5 text-base font-semibold text-brand-700 hover:underline">More about reports and automation<ArrowRight className="h-4 w-4" aria-hidden /></Link>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2">
            {AUTOMATIONS.map((a, i) => {
              const Icon = AUTOMATION_ICONS[i % AUTOMATION_ICONS.length];
              return (
                <li key={a.title} className="rounded-2xl border border-line bg-gradient-to-b from-white to-brand-50/50 p-6">
                  <Icon className="h-6 w-6 text-brand-600" aria-hidden />
                  <h3 className="mt-4 text-[17px] font-semibold text-ink">{a.title}</h3>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-muted">{a.text}</p>
                </li>
              );
            })}
          </ul>
        </Container>
      </section>

      {/* Pricing teaser */}
      <section aria-labelledby="pricing-title" className="bg-canvas py-20">
        <Container>
          <SectionHeading eyebrow="Pricing" title={<span id="pricing-title">Plans sized by your headcount</span>} text="Every plan starts with a 14-day free trial. Pick the one that fits the number of people you employ." />
          {plans.length === 0 ? (
            <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-line bg-white p-8 text-center">
              <p className="text-[17px] font-medium text-ink">Plans are being finalised.</p>
              <p className="mt-2 text-[15px] text-muted">Start your free trial today or contact us and we will share pricing for your team size.</p>
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><PrimaryCta /><SecondaryCta href="/contact">Contact us</SecondaryCta></div>
            </div>
          ) : (
            <>
              <ul className={`mx-auto mt-12 grid gap-5 ${plans.length === 1 ? "max-w-sm" : plans.length === 2 ? "max-w-2xl sm:grid-cols-2" : plans.length === 3 ? "md:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4"}`}>
                {plans.map((p) => (
                  <li key={p.code} className="flex flex-col rounded-2xl border border-line bg-white p-6 shadow-card">
                    <h3 className="text-lg font-semibold text-ink">{p.name}</h3>
                    <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5">
                      {p.priceMonthly > 0 ? (
                        <><span className="text-sm font-medium text-muted">{p.currency}</span><span className="text-3xl font-semibold tracking-tight text-ink tabular-nums">{num(p.priceMonthly)}</span><span className="text-[15px] text-muted">/ month</span></>
                      ) : <span className="text-3xl font-semibold tracking-tight text-ink">Free</span>}
                    </p>
                    <p className="mt-2 text-[15px] text-muted">Up to {num(p.maxEmployees)} employees</p>
                    <Link href={`/register?plan=${encodeURIComponent(p.code)}`} className="mt-5 inline-flex h-11 items-center justify-center rounded-xl border border-brand-600 px-4 text-[15px] font-semibold text-brand-700 hover:bg-brand-50">
                      Start free trial<span className="sr-only"> on the {p.name} plan</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-8 text-center"><Link href="/pricing" className="inline-flex items-center gap-1.5 text-base font-semibold text-brand-700 hover:underline">Compare plans and features<ArrowRight className="h-4 w-4" aria-hidden /></Link></p>
            </>
          )}
        </Container>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq-title" className="py-20">
        <Container>
          <SectionHeading eyebrow="Questions" title={<span id="faq-title">Frequently asked questions</span>} />
          <div className="mt-10"><Faq items={FAQS} /></div>
        </Container>
      </section>

      <CtaBand />
    </>
  );
}
