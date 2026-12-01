import type { Metadata } from "next";
import { Clock, Mail, MapPin, Phone } from "lucide-react";
import { ContactForm } from "@/components/marketing/ContactForm";
import { Container, SectionHeading } from "@/components/marketing/parts";
import { sendContactMessage } from "./actions";

export const metadata: Metadata = {
  title: "Contact",
  description: "Questions about NexHR, pricing or moving your HR and payroll? Send us a message and we will reply by e-mail.",
};

export default function ContactPage() {
  const email = process.env.CONTACT_EMAIL || "sales@nexhr.app";
  const details = [
    { icon: Mail, label: "E-mail", value: <a href={`mailto:${email}`} className="font-medium text-brand-700 hover:underline">{email}</a> },
    { icon: Phone, label: "Phone", value: "Share your number in the form and we will call you back." },
    { icon: Clock, label: "Hours", value: "Monday to Friday, 9:00 am to 6:00 pm (Pakistan time)" },
    { icon: MapPin, label: "Where we work", value: "Pakistan. We work with customers remotely, nationwide." },
  ];
  return (
    <section className="relative overflow-hidden">
      <div aria-hidden className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(208,238,223,0.9),transparent_70%)]" />
      <Container className="pb-24 pt-16 sm:pt-20">
        <SectionHeading as="h1" eyebrow="Contact" title="Talk to the NexHR team" text="Tell us about your company and what you want to fix. We will reply by e-mail." />
        <div className="mt-12 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <ContactForm action={sendContactMessage} />
          <aside aria-label="Contact details" className="h-fit rounded-2xl border border-line bg-canvas p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-ink">Other ways to reach us</h2>
            <dl className="mt-5 space-y-5">
              {details.map((d) => (
                <div key={d.label} className="flex gap-3.5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-brand-700 ring-1 ring-line"><d.icon className="h-5 w-5" aria-hidden /></span>
                  <div className="min-w-0">
                    <dt className="text-sm font-semibold text-ink">{d.label}</dt>
                    <dd className="mt-0.5 break-words text-[15px] text-muted">{d.value}</dd>
                  </div>
                </div>
              ))}
            </dl>
            <p className="mt-6 border-t border-line pt-5 text-sm text-muted">Already a customer? Use this form and mention your workspace name, or reply to any e-mail from us.</p>
          </aside>
        </div>
      </Container>
    </section>
  );
}
