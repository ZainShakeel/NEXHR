import type { Metadata } from "next";
import { Check } from "lucide-react";
import { MODULES } from "@/components/marketing/content";
import { Container, CtaBand, PrimaryCta, SecondaryCta, SectionHeading } from "@/components/marketing/parts";

export const metadata: Metadata = {
  title: "Features",
  description: "Everything in NexHR: core HR, geofenced attendance, leave, PKR payroll, recruitment, onboarding, performance, loans and expenses, assets, documents, helpdesk, reports and automation.",
};

export default function FeaturesPage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_70%_at_50%_-20%,rgba(208,238,223,0.9),transparent_70%)]" />
        <Container className="pb-12 pt-16 sm:pt-20">
          <SectionHeading as="h1" eyebrow="Features" title="One system for the whole employee journey" text="Twelve modules that work from the same employee record, from the first job application to the final settlement." />
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row"><PrimaryCta /><SecondaryCta href="/pricing">View pricing</SecondaryCta></div>
          <nav aria-label="Modules" className="mx-auto mt-12 max-w-4xl">
            <ul className="flex flex-wrap justify-center gap-2">
              {MODULES.map((m) => (
                <li key={m.id}><a href={`#${m.id}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3.5 py-1.5 text-sm font-medium text-ink hover:border-brand-300 hover:text-brand-700"><m.icon className="h-4 w-4 text-brand-600" aria-hidden />{m.title}</a></li>
              ))}
            </ul>
          </nav>
        </Container>
      </section>

      <Container className="pb-20">
        <div className="divide-y divide-line">
          {MODULES.map((m, i) => (
            <section key={m.id} id={m.id} aria-labelledby={`${m.id}-title`} className="grid scroll-mt-24 gap-8 py-12 md:grid-cols-[0.9fr_1.1fr] md:gap-12">
              <div>
                <span className="grid h-12 w-12 place-items-center rounded-xl bg-brand-600 text-white"><m.icon className="h-6 w-6" aria-hidden /></span>
                <p className="mt-5 text-sm font-semibold uppercase tracking-[0.14em] text-brand-700">Module {String(i + 1).padStart(2, "0")}</p>
                <h2 id={`${m.id}-title`} className="mt-1 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">{m.title}</h2>
                <p className="mt-3 text-[17px] leading-relaxed text-muted">{m.intro}</p>
              </div>
              <ul className="grid content-start gap-3 rounded-2xl border border-line bg-canvas p-6 sm:p-7">
                {m.bullets.map((b) => (
                  <li key={b} className="flex gap-3 text-[15px] leading-relaxed text-ink"><Check className="mt-0.5 h-5 w-5 shrink-0 text-brand-600" aria-hidden />{b}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Container>

      <CtaBand title="See it with your own team" text="Start a free 14-day trial and add your first employees today." />
    </>
  );
}
