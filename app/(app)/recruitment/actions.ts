"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { CandidateStage, EmploymentType, JobStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { act, bool, optNum, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession, type Session } from "@/lib/session";
import { assertAdmin, isAdmin } from "@/lib/permissions";
import { audit, notifyAdmins, notifyEmployees, sendMail } from "@/lib/notify";
import { saveUpload } from "@/lib/files";
import { createEmployee } from "@/lib/employees";
import { fmtDate, fmtDateTime, parseDate, parseDateTimeLocal } from "@/lib/dates";
import { money, round2 } from "@/lib/format";
import {
  assertCandidate, EMPLOYMENT_TYPES, INTERVIEW_MODE_LABEL, INTERVIEW_MODES, jobScope, logActivity, SOURCES, STAGE_LABEL, STAGES, WORK_MODES,
} from "@/lib/recruitment";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const refresh = () => revalidatePath("/recruitment", "layout");

/** Returns the id when it belongs to the company, null when empty; throws when it is foreign. */
async function ownId(kind: "department" | "designation" | "branch" | "employee", id: string | null, companyId: string, label: string): Promise<string | null> {
  if (!id) return null;
  const where = { id, companyId };
  const n = kind === "department" ? await db.department.count({ where })
    : kind === "designation" ? await db.designation.count({ where })
    : kind === "branch" ? await db.branch.count({ where })
    : await db.employee.count({ where });
  if (!n) throw new UserError(`${label} was not found.`);
  return id;
}
function oneOf<T extends string>(value: string, list: readonly T[], fallback: T): T {
  return (list as readonly string[]).includes(value) ? (value as T) : fallback;
}
function ratingOf(v: number | null): number | null {
  if (v == null) return null;
  if (!Number.isInteger(v) || v < 1 || v > 5) throw new UserError("Rating must be between 1 and 5.");
  return v;
}
function positive(v: number | null, label: string): number | null {
  if (v == null) return null;
  if (v < 0) throw new UserError(`${label} cannot be negative.`);
  return round2(v);
}

// ───────────────────────────── Jobs ─────────────────────────────

export async function saveJob(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const title = reqStr(fd, "title", "Job title");
    const description = reqStr(fd, "description", "Description");
    const openings = optNum(fd, "openings") ?? 1;
    if (!Number.isInteger(openings) || openings < 1 || openings > 500) throw new UserError("Openings must be a whole number of at least 1.");
    const salaryMin = positive(optNum(fd, "salaryMin"), "Minimum salary");
    const salaryMax = positive(optNum(fd, "salaryMax"), "Maximum salary");
    if (salaryMin != null && salaryMax != null && salaryMax < salaryMin) throw new UserError("Maximum salary cannot be lower than the minimum salary.");
    const closingRaw = str(fd, "closingDate");
    const closingDate = closingRaw ? parseDate(closingRaw) : null;
    if (closingRaw && !closingDate) throw new UserError("Please enter a valid closing date.");
    const data = {
      title, description, openings, salaryMin, salaryMax, closingDate,
      requirements: optStr(fd, "requirements"),
      showSalary: bool(fd, "showSalary"),
      employmentType: oneOf<EmploymentType>(str(fd, "employmentType"), EMPLOYMENT_TYPES, "FULL_TIME"),
      workMode: oneOf(str(fd, "workMode"), WORK_MODES, "ONSITE"),
      departmentId: await ownId("department", optStr(fd, "departmentId"), s.companyId, "Department"),
      designationId: await ownId("designation", optStr(fd, "designationId"), s.companyId, "Designation"),
      branchId: await ownId("branch", optStr(fd, "branchId"), s.companyId, "Branch"),
      hiringManagerId: await ownId("employee", optStr(fd, "hiringManagerId"), s.companyId, "Hiring manager"),
    };
    let jobId = id;
    let previousManager: string | null = null;
    if (id) {
      const existing = await db.jobOpening.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Job not found.");
      previousManager = existing.hiringManagerId;
      await db.jobOpening.update({ where: { id }, data });
    } else {
      const publish = str(fd, "intent") === "publish";
      const job = await db.jobOpening.create({ data: { ...data, companyId: s.companyId, status: publish ? "OPEN" : "DRAFT", publishedAt: publish ? new Date() : null } });
      jobId = job.id;
    }
    if (data.hiringManagerId && data.hiringManagerId !== previousManager && data.hiringManagerId !== s.employeeId) {
      await notifyEmployees([data.hiringManagerId], { title: `You are the hiring manager for ${title}`, body: "Review candidates as they apply.", link: `/recruitment/jobs/${jobId}` });
    }
    await audit(s, id ? "UPDATE" : "CREATE", "JobOpening", jobId, `${id ? "Updated" : "Created"} job opening ${title}`);
    refresh();
    return id ? "Job updated" : "Job created";
  });
}

export async function setJobStatus(id: string, status: JobStatus): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const job = await db.jobOpening.findFirst({ where: { id, companyId: s.companyId } });
    if (!job) throw new UserError("Job not found.");
    if (!["OPEN", "ON_HOLD", "CLOSED"].includes(status)) throw new UserError("Unknown status.");
    if (job.status === status) return;
    await db.jobOpening.update({ where: { id }, data: { status, publishedAt: status === "OPEN" && !job.publishedAt ? new Date() : job.publishedAt } });
    const verb = status === "OPEN" ? (job.status === "DRAFT" ? "Published" : "Reopened") : status === "ON_HOLD" ? "Put on hold" : "Closed";
    await audit(s, "UPDATE", "JobOpening", id, `${verb} job opening ${job.title}`);
    if (job.hiringManagerId && job.hiringManagerId !== s.employeeId) {
      await notifyEmployees([job.hiringManagerId], { title: `${job.title}: ${verb.toLowerCase()}`, link: `/recruitment/jobs/${id}` });
    }
    refresh();
    return `${verb}: ${job.title}`;
  });
}

export async function deleteJob(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const job = await db.jobOpening.findFirst({ where: { id, companyId: s.companyId }, include: { _count: { select: { candidates: true } } } });
    if (!job) throw new UserError("Job not found.");
    if (job._count.candidates > 0) throw new UserError("This job has candidates and cannot be deleted. Close it instead.");
    await db.jobOpening.delete({ where: { id } });
    await audit(s, "DELETE", "JobOpening", id, `Deleted job opening ${job.title}`);
    refresh();
    return "Job deleted";
  });
}

// ───────────────────────────── Candidates ─────────────────────────────

export async function addCandidate(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const job = await db.jobOpening.findFirst({ where: { id: reqStr(fd, "jobId", "Job"), ...jobScope(s) } });
    if (!job) throw new UserError("Job not found.");
    const name = reqStr(fd, "name", "Name");
    const email = reqStr(fd, "email", "E-mail").toLowerCase();
    if (!EMAIL_RE.test(email)) throw new UserError("Please enter a valid e-mail address.");
    if (await db.candidate.findFirst({ where: { jobId: job.id, email: { equals: email, mode: "insensitive" } } })) {
      throw new UserError("A candidate with this e-mail already exists for this job.");
    }
    const noticePeriodDays = optNum(fd, "noticePeriodDays");
    if (noticePeriodDays != null && (!Number.isInteger(noticePeriodDays) || noticePeriodDays < 0)) throw new UserError("Notice period must be a whole number of days.");
    const resumeFileId = await saveUpload(s, fd.get("resume"));
    const source = oneOf(str(fd, "source"), SOURCES, "OTHER");
    const c = await db.candidate.create({
      data: {
        companyId: s.companyId, jobId: job.id, name, email, source, resumeFileId, noticePeriodDays,
        phone: optStr(fd, "phone"), currentCompany: optStr(fd, "currentCompany"), coverLetter: optStr(fd, "coverLetter"),
        currentSalary: positive(optNum(fd, "currentSalary"), "Current salary"),
        expectedSalary: positive(optNum(fd, "expectedSalary"), "Expected salary"),
        activities: { create: { text: `Added manually to ${job.title}`, byName: s.name } },
      },
    });
    if (job.hiringManagerId && job.hiringManagerId !== s.employeeId) {
      await notifyEmployees([job.hiringManagerId], { title: `New candidate for ${job.title}`, body: name, link: `/recruitment/candidates/${c.id}` });
    }
    await audit(s, "CREATE", "Candidate", c.id, `Added candidate ${name} for ${job.title}`);
    refresh();
    return "Candidate added";
  });
}

export async function moveStage(candidateId: string, stage: CandidateStage): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const c = await assertCandidate(s, candidateId);
    if (!(STAGES as readonly string[]).includes(stage)) throw new UserError("Unknown stage.");
    if (c.stage === stage) return;
    if (c.stage === "HIRED" || c.employeeId) throw new UserError("This candidate has already been hired and converted into an employee.");
    if (stage === "HIRED") throw new UserError("To hire, open the candidate and use \"Hire and create employee\".");
    await db.candidate.update({ where: { id: c.id }, data: { stage, rejectionReason: stage === "REJECTED" ? c.rejectionReason : null } });
    await logActivity(c.id, `Stage changed from ${STAGE_LABEL[c.stage]} to ${STAGE_LABEL[stage]}`, s.name);
    refresh();
    return `${c.name} moved to ${STAGE_LABEL[stage]}`;
  });
}

export async function setRating(candidateId: string, rating: number): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const c = await assertCandidate(s, candidateId);
    const value = rating === 0 ? null : ratingOf(rating);
    await db.candidate.update({ where: { id: c.id }, data: { rating: value } });
    await logActivity(c.id, value ? `Rated ${value}/5` : "Rating cleared", s.name);
    refresh();
    return "Rating saved";
  });
}

export async function addNote(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const c = await assertCandidate(s, reqStr(fd, "candidateId", "Candidate"));
    const text = reqStr(fd, "text", "Note");
    await logActivity(c.id, `Note: ${text.slice(0, 2000)}`, s.name);
    refresh();
    return "Note added";
  });
}

export async function deleteCandidate(candidateId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const c = await db.candidate.findFirst({ where: { id: candidateId, companyId: s.companyId }, include: { job: { select: { title: true } } } });
    if (!c) throw new UserError("Candidate not found.");
    if (c.employeeId) throw new UserError("A hired candidate cannot be deleted.");
    await db.candidate.delete({ where: { id: c.id } });
    if (c.resumeFileId) await db.storedFile.deleteMany({ where: { id: c.resumeFileId, companyId: s.companyId } });
    await audit(s, "DELETE", "Candidate", c.id, `Deleted candidate ${c.name} (${c.job.title})`);
    refresh();
    redirect("/recruitment?tab=candidates");
  });
}

// ───────────────────────────── Interviews ─────────────────────────────

export async function scheduleInterview(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const c = await assertCandidate(s, reqStr(fd, "candidateId", "Candidate"));
    if (c.stage === "HIRED" || c.stage === "REJECTED") throw new UserError(`This candidate is ${STAGE_LABEL[c.stage].toLowerCase()}; interviews can no longer be scheduled.`);
    const tz = s.company.timezone;
    const scheduledAt = parseDateTimeLocal(fd.get("scheduledAt"), tz);
    if (!scheduledAt) throw new UserError("Please choose the interview date and time.");
    const durationMin = optNum(fd, "durationMin") ?? 45;
    if (!Number.isInteger(durationMin) || durationMin < 5 || durationMin > 480) throw new UserError("Duration must be between 5 and 480 minutes.");
    const title = str(fd, "title") || "Interview";
    const mode = oneOf(str(fd, "mode"), INTERVIEW_MODES, "ONSITE");
    const location = optStr(fd, "location");
    const interviewerId = await ownId("employee", optStr(fd, "interviewerId"), s.companyId, "Interviewer");
    const interviewer = interviewerId ? await db.employee.findUnique({ where: { id: interviewerId }, select: { firstName: true, lastName: true } }) : null;
    await db.interview.create({ data: { candidateId: c.id, title, scheduledAt, durationMin, mode, location, interviewerId } });
    const when = fmtDateTime(scheduledAt, tz);
    await logActivity(c.id, `${title} scheduled for ${when} (${INTERVIEW_MODE_LABEL[mode]})${interviewer ? ` with ${interviewer.firstName} ${interviewer.lastName}` : ""}`, s.name);
    if (c.stage === "APPLIED" || c.stage === "SCREENING") {
      await db.candidate.update({ where: { id: c.id }, data: { stage: "INTERVIEW" } });
      await logActivity(c.id, `Stage changed from ${STAGE_LABEL[c.stage]} to ${STAGE_LABEL.INTERVIEW}`, s.name);
    }
    if (interviewerId) {
      await notifyEmployees([interviewerId], { title: `Interview: ${c.name} for ${c.job.title}`, body: `${when} · ${INTERVIEW_MODE_LABEL[mode]}${location ? ` · ${location}` : ""}`, link: `/recruitment/candidates/${c.id}`, type: "ACTION" });
    }
    if (bool(fd, "emailCandidate")) {
      await sendMail({
        to: c.email, companyId: s.companyId, subject: `Interview invitation — ${c.job.title} at ${s.company.name}`,
        text: `Dear ${c.name},\n\nThank you for your interest in the ${c.job.title} position at ${s.company.name}. We would like to invite you to an interview.\n\n${title}\nWhen: ${when} (${tz})\nDuration: ${durationMin} minutes\nFormat: ${INTERVIEW_MODE_LABEL[mode]}${location ? `\n${mode === "ONSITE" ? "Location" : "Link / details"}: ${location}` : ""}${interviewer ? `\nInterviewer: ${interviewer.firstName} ${interviewer.lastName}` : ""}\n\nIf this time does not suit you, simply reply to this e-mail and we will arrange another slot.\n\nKind regards,\n${s.company.name} Hiring Team`,
      });
    }
    refresh();
    return "Interview scheduled";
  });
}

async function loadInterview(s: Session, id: string) {
  const iv = await db.interview.findFirst({ where: { id, candidate: { companyId: s.companyId } }, include: { candidate: { include: { job: true } } } });
  if (!iv) throw new UserError("Interview not found.");
  return iv;
}

export async function recordInterview(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const iv = await loadInterview(s, reqStr(fd, "interviewId", "Interview"));
    if (!isAdmin(s) && (!s.employeeId || iv.interviewerId !== s.employeeId)) throw new UserError("Only the interviewer or an HR admin can record the outcome.");
    const status = oneOf(str(fd, "status"), ["COMPLETED", "NO_SHOW", "CANCELLED"] as const, "COMPLETED");
    const rating = status === "COMPLETED" ? ratingOf(optNum(fd, "rating")) : null;
    const feedback = optStr(fd, "feedback");
    if (status === "COMPLETED" && !rating) throw new UserError("Please give a rating for the completed interview.");
    await db.interview.update({ where: { id: iv.id }, data: { status, rating, feedback } });
    const label = status === "COMPLETED" ? `completed${rating ? ` — rated ${rating}/5` : ""}` : status === "NO_SHOW" ? "marked as no-show" : "cancelled";
    await logActivity(iv.candidateId, `${iv.title} ${label}${feedback ? `. Feedback: ${feedback.slice(0, 1500)}` : ""}`, s.name);
    const note = { title: `Interview feedback: ${iv.candidate.name}`, body: `${iv.title} ${label}`, link: `/recruitment/candidates/${iv.candidateId}` };
    await notifyAdmins(s.companyId, note, s.userId);
    if (iv.candidate.job.hiringManagerId && iv.candidate.job.hiringManagerId !== s.employeeId) await notifyEmployees([iv.candidate.job.hiringManagerId], note);
    refresh();
    return "Interview outcome saved";
  });
}

// ───────────────────────────── Offer / reject / hire ─────────────────────────────

export async function makeOffer(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const c = await assertCandidate(s, reqStr(fd, "candidateId", "Candidate"));
    if (c.stage === "HIRED" || c.employeeId) throw new UserError("This candidate has already been hired.");
    const offeredSalary = optNum(fd, "offeredSalary");
    if (!offeredSalary || offeredSalary <= 0) throw new UserError("Please enter the offered monthly salary.");
    const offerDate = parseDate(fd.get("offerDate"));
    if (!offerDate) throw new UserError("Please enter the offer date.");
    const joiningRaw = str(fd, "joiningDate");
    const joiningDate = joiningRaw ? parseDate(joiningRaw) : null;
    if (joiningDate && joiningDate < offerDate) throw new UserError("The joining date cannot be before the offer date.");
    await db.candidate.update({ where: { id: c.id }, data: { stage: "OFFER", offeredSalary: round2(offeredSalary), offerDate, joiningDate, rejectionReason: null } });
    const cur = s.company.currency;
    await logActivity(c.id, `Offer made: ${money(round2(offeredSalary), cur)} per month${joiningDate ? `, proposed joining ${fmtDate(joiningDate)}` : ""}${c.stage !== "OFFER" ? ` (stage ${STAGE_LABEL[c.stage]} → Offer)` : ""}`, s.name);
    if (bool(fd, "emailCandidate")) {
      await sendMail({
        to: c.email, companyId: s.companyId, subject: `Your offer from ${s.company.name} — ${c.job.title}`,
        text: `Dear ${c.name},\n\nWe are delighted to offer you the position of ${c.job.title} at ${s.company.name}.\n\nMonthly salary: ${money(round2(offeredSalary), cur)}\nOffer date: ${fmtDate(offerDate)}${joiningDate ? `\nProposed joining date: ${fmtDate(joiningDate)}` : ""}\n\nPlease reply to this e-mail to confirm your acceptance or to discuss any questions. A formal offer letter will follow.\n\nKind regards,\n${s.company.name} Hiring Team`,
      });
    }
    if (c.job.hiringManagerId && c.job.hiringManagerId !== s.employeeId) await notifyEmployees([c.job.hiringManagerId], { title: `Offer made to ${c.name}`, body: c.job.title, link: `/recruitment/candidates/${c.id}` });
    await audit(s, "UPDATE", "Candidate", c.id, `Made an offer to ${c.name} for ${c.job.title}`);
    refresh();
    return "Offer recorded";
  });
}

export async function rejectCandidate(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const c = await assertCandidate(s, reqStr(fd, "candidateId", "Candidate"));
    if (c.stage === "HIRED" || c.employeeId) throw new UserError("This candidate has already been hired.");
    const reason = reqStr(fd, "reason", "Reason");
    await db.candidate.update({ where: { id: c.id }, data: { stage: "REJECTED", rejectionReason: reason } });
    await logActivity(c.id, `Rejected at ${STAGE_LABEL[c.stage]} stage. Reason: ${reason.slice(0, 1500)}`, s.name);
    if (bool(fd, "emailCandidate")) {
      await sendMail({
        to: c.email, companyId: s.companyId, subject: `Your application for ${c.job.title} at ${s.company.name}`,
        text: `Dear ${c.name},\n\nThank you for taking the time to apply for the ${c.job.title} position at ${s.company.name} and for your interest in joining us.\n\nAfter careful consideration we have decided not to move forward with your application at this time. This was not an easy decision, and we truly appreciate the effort you put in.\n\nWe will keep your profile on file and encourage you to apply for future openings that match your experience.\n\nWe wish you every success in your search.\n\nKind regards,\n${s.company.name} Hiring Team`,
      });
    }
    await audit(s, "UPDATE", "Candidate", c.id, `Rejected candidate ${c.name} (${c.job.title})`);
    refresh();
    return "Candidate rejected";
  });
}

export async function hireCandidate(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const c = await assertCandidate(s, reqStr(fd, "candidateId", "Candidate"));
    if (c.employeeId || c.stage === "HIRED") throw new UserError("This candidate has already been converted into an employee.");
    if (c.stage === "REJECTED") throw new UserError("This candidate was rejected. Move them back into the pipeline before hiring.");
    const firstName = reqStr(fd, "firstName", "First name");
    const lastName = str(fd, "lastName");
    const email = reqStr(fd, "email", "Work e-mail");
    const joinDate = parseDate(fd.get("joinDate"));
    if (!joinDate) throw new UserError("Please enter the joining date.");
    const basicSalary = optNum(fd, "basicSalary");
    if (basicSalary != null && basicSalary < 0) throw new UserError("Basic salary cannot be negative.");
    const { employee } = await createEmployee(s.companyId, {
      firstName, lastName, email, joinDate, basicSalary,
      phone: c.phone, personalEmail: c.email,
      departmentId: await ownId("department", optStr(fd, "departmentId"), s.companyId, "Department"),
      designationId: await ownId("designation", optStr(fd, "designationId"), s.companyId, "Designation"),
      branchId: await ownId("branch", optStr(fd, "branchId"), s.companyId, "Branch"),
      managerId: await ownId("employee", optStr(fd, "managerId"), s.companyId, "Manager"),
      employmentType: oneOf<EmploymentType>(str(fd, "employmentType"), EMPLOYMENT_TYPES, c.job.employmentType),
      workMode: oneOf(str(fd, "workMode"), WORK_MODES, "ONSITE"),
    }, s.name);
    await db.candidate.update({ where: { id: c.id }, data: { stage: "HIRED", employeeId: employee.id, joiningDate: joinDate } });
    await logActivity(c.id, `Hired — employee ${employee.code} created, joining ${fmtDate(joinDate)}`, s.name);
    const hires = await db.candidate.count({ where: { jobId: c.jobId, stage: "HIRED" } });
    let closed = false;
    if (hires >= c.job.openings && c.job.status !== "CLOSED") {
      await db.jobOpening.update({ where: { id: c.jobId }, data: { status: "CLOSED" } });
      closed = true;
    }
    if (c.job.hiringManagerId && c.job.hiringManagerId !== s.employeeId) {
      await notifyEmployees([c.job.hiringManagerId], { title: `${c.name} has been hired`, body: `${c.job.title}${closed ? " — all openings filled, job closed" : ""}`, link: `/recruitment/jobs/${c.jobId}`, type: "SUCCESS" });
    }
    await audit(s, "CREATE", "Employee", employee.id, `Hired candidate ${c.name} as ${employee.code} (${c.job.title})${closed ? "; job closed automatically" : ""}`);
    refresh();
    revalidatePath("/people");
    revalidatePath("/onboarding");
    return { message: `${c.name} is now employee ${employee.code}${closed ? ". All openings are filled, so the job was closed." : "."}`, data: { employeeId: employee.id } };
  });
}
