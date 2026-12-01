"use server";
import { db } from "@/lib/db";
import { act, optNum, str, UserError, type ActionResult } from "@/lib/action";
import { saveUpload } from "@/lib/files";
import { notifyAdmins, notifyEmployees, sendMail } from "@/lib/notify";
import { round2 } from "@/lib/format";
import { getCareersCompany, publicJobWhere } from "@/lib/recruitment/careers";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Public application. `slug` and `jobId` are bound on the server from the URL; the company is always
 * resolved from the slug and the job must be an open job of that company — nothing tenant-related is read from the form.
 */
export async function applyToJob(slug: string, jobId: string, _: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    // Honeypot: real visitors never see or fill this field. Pretend it worked so bots do not retry.
    if (str(fd, "website")) return { message: "received" };

    const company = await getCareersCompany(slug);
    const job = company ? await db.jobOpening.findFirst({ where: { id: jobId, ...publicJobWhere(company.id, company.timezone) } }) : null;
    if (!company || !job) throw new UserError("This position is no longer accepting applications.");

    const name = str(fd, "name").slice(0, 120);
    const email = str(fd, "email").toLowerCase().slice(0, 160);
    const phone = str(fd, "phone").slice(0, 40);
    if (name.length < 2) throw new UserError("Please enter your full name.");
    if (!EMAIL_RE.test(email)) throw new UserError("Please enter a valid e-mail address.");
    if (phone.replace(/\D/g, "").length < 7) throw new UserError("Please enter a phone number we can reach you on.");

    const expectedSalary = optNum(fd, "expectedSalary");
    if (expectedSalary != null && (expectedSalary < 0 || expectedSalary > 1e9)) throw new UserError("Please enter a valid expected salary.");
    const noticePeriodDays = optNum(fd, "noticePeriodDays");
    if (noticePeriodDays != null && (!Number.isInteger(noticePeriodDays) || noticePeriodDays < 0 || noticePeriodDays > 365)) throw new UserError("Notice period must be between 0 and 365 days.");

    const dup = await db.candidate.findFirst({ where: { jobId: job.id, email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (dup) throw new UserError("You have already applied for this position with this e-mail address. We will be in touch.");

    const file = fd.get("resume");
    if (!file || typeof file === "string" || file.size === 0) throw new UserError("Please attach your resume (PDF or Word document).");
    if (!/\.(pdf|docx?)$/i.test(file.name)) throw new UserError("Your resume must be a PDF or Word document (.pdf, .doc, .docx).");
    const resumeFileId = await saveUpload({ companyId: company.id, name: "Careers page" }, file, {});

    const c = await db.candidate.create({
      data: {
        companyId: company.id, jobId: job.id, name, email, phone, resumeFileId, source: "CAREERS_PAGE", stage: "APPLIED",
        currentCompany: str(fd, "currentCompany").slice(0, 120) || null,
        expectedSalary: expectedSalary != null ? round2(expectedSalary) : null,
        noticePeriodDays,
        coverLetter: str(fd, "coverLetter").slice(0, 5000) || null,
        activities: { create: { text: "Applied through the careers page", byName: name } },
      },
    });

    const note = { title: `New application: ${name}`, body: job.title, link: `/recruitment/candidates/${c.id}`, type: "ACTION" as const };
    await notifyAdmins(company.id, note);
    if (job.hiringManagerId) await notifyEmployees([job.hiringManagerId], note);
    await sendMail({
      to: email, companyId: company.id, subject: `We received your application — ${job.title} at ${company.name}`,
      text: `Dear ${name},\n\nThank you for applying for the ${job.title} position at ${company.name}. This e-mail confirms that we have received your application.\n\nOur hiring team will review it carefully, and we will contact you if your profile matches what we are looking for.\n\nKind regards,\n${company.name} Hiring Team`,
    });
    return { message: "received" };
  });
}
