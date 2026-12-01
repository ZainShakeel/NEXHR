import type { Metadata } from "next";
import { Check } from "lucide-react";
import { PricingCards } from "@/components/marketing/PricingCards";
import { Container, CtaBand, Faq, PrimaryCta, SecondaryCta, SectionHeading } from "@/components/marketing/parts";
import { getPublicPlans } from "@/lib/platform/public-plans";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Pricing",
  description: "NexHR plans are sized by the number of employees. Every plan starts with a 14-day free trial, with monthly or yearly billing in PKR.",
};

const NOTES = [
  { title: "Sized by headcount", text: "Plans differ by the number of employees you can have in your workspace. Former employees keep their history and do not count." },
  { title: "Trial first, pay later", text: "Every workspace starts with a 14-day free trial. No card is needed to sign up, and your data stays when you move to a paid plan." },
  { title: "Monthly or yearly", text: "Pay month by month, or once a year where a yearly price is offered. Our team confirms the payment and activates your plan." },
  { title: "Change when you grow", text: "Hired past your limit? Request a larger plan from Settings, Plan and billing at any time." },
];
const PRICING_FAQS = [
  { q: "What happens when the trial ends?", a: "You are reminded before the trial ends and again when it does. Choose a plan from Settings, Plan and billing to continue. Your data is kept." },
  { q: "How do we pay?", a: "Request a plan from inside your workspace and our team will share payment details. Once the payment is confirmed, the plan is activated for the paid period and you receive a confirmation by e-mail." },
  { q: "Which employees count towards the limit?", a: "People who currently work for you: on probation, active or serving notice. Employees who have resigned or been terminated stay on record without using your limit." },
  { q: "Can we switch between monthly and yearly billing?", a: "Yes. Choose the billing period each time you renew." },
  { q: "Do you offer a plan for larger teams?", a: "If your headcount is above the largest plan listed, contact us and we will set up a plan for your size." },
];

export default async function PricingPage() {
  const plans = await getPublicPlans();
  return (
    <>
      <section className="relative overflow-hidden">
        <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_70%_at_50%_-20%,rgba(208,238,223,0.9),transparent_70%)]" />
        <Container className="pb-16 pt-16 sm:pt-20">
          <SectionHeading as="h1" eyebrow="Pricing" title="Simple plans that grow with your team" text="Start with a 14-day free trial. Choose a plan when you are ready." />
          <div className="mt-12">
            {plans.length === 0 ? (
              <div className="mx-auto max-w-xl rounded-2xl border border-line bg-white p-8 text-center shadow-card">
                <h2 className="text-xl font-semibold text-ink">Plans are being finalised</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">Published prices will appear here shortly. You can start a free trial now, or contact us for pricing that fits your headcount.</p>
                <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row"><PrimaryCta /><SecondaryCta href="/contact">Contact us</SecondaryCta></div>
              </div>
            ) : <PricingCards plans={plans} />}
          </div>
          <p className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted">
            {["14-day free trial on every plan", "No card required to start", "Your data stays when you upgrade"].map((t) => (
              <span key={t} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-brand-600" aria-hidden />{t}</span>
            ))}
          </p>
        </Container>
      </section>

      <section aria-labelledby="notes-title" className="bg-canvas py-20">
        <Container>
          <SectionHeading title={<span id="notes-title">How plans work</span>} />
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {NOTES.map((n) => (
              <li key={n.title} className="rounded-2xl border border-line bg-white p-6">
                <h3 className="text-[17px] font-semibold text-ink">{n.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">{n.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      <section aria-labelledby="pricing-faq-title" className="py-20">
        <Container>
          <SectionHeading eyebrow="Questions" title={<span id="pricing-faq-title">Pricing questions</span>} />
          <div className="mt-10"><Faq items={PRICING_FAQS} /></div>
        </Container>
      </section>

      <CtaBand />
    </>
  );
}
