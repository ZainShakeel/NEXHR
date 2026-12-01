import type { Metadata } from "next";
import { Compass, HeartHandshake, Lock, SlidersHorizontal } from "lucide-react";
import { Container, CtaBand, SectionHeading } from "@/components/marketing/parts";

export const metadata: Metadata = {
  title: "About",
  description: "NexHR exists to give growing companies in Pakistan one dependable system for people, time and payroll.",
};

const PRINCIPLES = [
  { icon: Compass, title: "Local by design", text: "Payroll in PKR, salaried tax slabs by fiscal year, EOBI, provident fund, CNIC and NTN fields. The details that matter here are part of the product, not an afterthought." },
  { icon: SlidersHorizontal, title: "Your policy, not ours", text: "Weekends, grace minutes, leave quotas, pay day, overtime and deductions are settings. NexHR adapts to how your company already works." },
  { icon: HeartHandshake, title: "Useful for everyone", text: "Employees check in, apply for leave and see payslips. Managers approve for their team. HR and owners see the whole company. Each person gets what they need and no more." },
  { icon: Lock, title: "Careful with data", text: "Every company has its own workspace. Access follows roles and reporting lines, and changes made by admins are written to an audit log." },
];

export default function AboutPage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_70%_at_50%_-20%,rgba(208,238,223,0.9),transparent_70%)]" />
        <Container className="pb-16 pt-16 sm:pt-20">
          <SectionHeading as="h1" eyebrow="About NexHR" title="Smarter people. Stronger business." text="We build HR software for companies that have outgrown registers and spreadsheets but do not want an enterprise project to replace them." />
        </Container>
      </section>

      <section aria-labelledby="mission-title" className="pb-20">
        <Container className="grid gap-10 lg:grid-cols-2 lg:gap-16">
          <div>
            <h2 id="mission-title" className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Our mission</h2>
            <div className="mt-4 space-y-4 text-[17px] leading-relaxed text-muted">
              <p>Give every growing company in Pakistan one dependable place for its people, their time and their pay.</p>
              <p>In many small and mid-sized companies, attendance lives in one register, leave in another, salaries in a spreadsheet and employee files in a cabinet. The numbers rarely agree, and the end of the month becomes a week of reconciling them.</p>
              <p>NexHR replaces that with a single record per employee. Attendance, leave, loans and expenses flow into payroll, so the people who run HR can spend their time on the team instead of on the paperwork.</p>
            </div>
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Why we built it this way</h2>
            <div className="mt-4 space-y-4 text-[17px] leading-relaxed text-muted">
              <p>HR tools made for other markets tend to miss the things a Pakistani payroll needs, and tools made for large enterprises ask for months of setup. We wanted something a company can start using in an afternoon.</p>
              <p>So a new workspace arrives ready: leave types, salary components, tax slabs, onboarding and offboarding checklists and letter templates are already there. You change what does not fit and start working.</p>
              <p>The routine parts run on a schedule. Days are closed, balances accrue and payroll is drafted, with people stepping in to review and approve.</p>
            </div>
          </div>
        </Container>
      </section>

      <section aria-labelledby="principles-title" className="bg-canvas py-20">
        <Container>
          <SectionHeading eyebrow="What guides us" title={<span id="principles-title">Principles behind the product</span>} />
          <ul className="mt-12 grid gap-5 sm:grid-cols-2">
            {PRINCIPLES.map((p) => (
              <li key={p.title} className="rounded-2xl border border-line bg-white p-7">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><p.icon className="h-5 w-5" aria-hidden /></span>
                <h3 className="mt-4 text-lg font-semibold text-ink">{p.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{p.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <div className="pt-20"><CtaBand title="Try NexHR with your team" text="Create a workspace and see how your month looks with everything in one place." /></div>
    </>
  );
}
