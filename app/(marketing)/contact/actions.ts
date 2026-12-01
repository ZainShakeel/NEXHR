"use server";
import { db } from "@/lib/db";
import { act, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { sendMail } from "@/lib/notify";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SUBJECT_PREFIX = "Website contact:";

/** Public contact form: validates the message and hands it to the platform contact address (always recorded in the e-mail log). */
export async function sendContactMessage(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const thanks = "We have received your message and will reply by e-mail as soon as we can.";
    // Honeypot: bots fill the hidden field. Pretend it worked and store nothing.
    if (str(fd, "website")) return thanks;

    const name = reqStr(fd, "name", "Your name").slice(0, 100);
    const email = reqStr(fd, "email", "Work e-mail").toLowerCase().slice(0, 160);
    if (!EMAIL_RE.test(email)) throw new UserError("Please enter a valid e-mail address so we can reply to you.");
    const company = str(fd, "company").slice(0, 120);
    const phone = str(fd, "phone").slice(0, 30);
    if (phone && !/^[0-9+()\-\s]{6,30}$/.test(phone)) throw new UserError("Please enter a valid phone number, or leave it empty.");
    const message = reqStr(fd, "message", "Your message");
    if (message.length < 10) throw new UserError("Please tell us a little more so we can help (at least 10 characters).");
    if (message.length > 3000) throw new UserError("Your message is too long. Please keep it under 3,000 characters.");

    const to = process.env.CONTACT_EMAIL || "sales@nexhr.app";
    // Light flood protection for a public endpoint.
    const recent = await db.emailLog.count({ where: { to, subject: { startsWith: SUBJECT_PREFIX }, createdAt: { gte: new Date(Date.now() - 10 * 60_000) } } });
    if (recent >= 30) throw new UserError("We are receiving a lot of messages right now. Please try again in a few minutes.");

    await sendMail({
      to, companyId: null,
      subject: `${SUBJECT_PREFIX} ${name}${company ? ` (${company})` : ""}`.replace(/[\r\n]+/g, " ").slice(0, 200),
      text: `New message from the NexHR website contact form.\n\nName: ${name}\nCompany: ${company || "-"}\nE-mail: ${email}\nPhone: ${phone || "-"}\n\nMessage:\n${message}`,
    });
    return thanks;
  });
}
