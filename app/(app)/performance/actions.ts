"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, optStr, reqStr, str, UserError, type ActionResult } from "@/lib/action";
import { requireSession } from "@/lib/session";
import { assertAdmin, canManage, isAdmin, myEmployeeId } from "@/lib/permissions";
import { audit, notifyAdmins, notifyEmployees } from "@/lib/notify";
import { fmtDate, parseDate } from "@/lib/dates";
import { fullName } from "@/lib/format";
import { COMPETENCIES, goalStatusFor, parseCompetencies } from "@/lib/performance";

function readRating(fd: FormData, key: string, label: string): number {
  const n = Number(str(fd, key));
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new UserError(`Please choose a rating from 1 to 5 for "${label}".`);
  return n;
}
function refresh(extra?: string) {
  revalidatePath("/performance");
  if (extra) revalidatePath(extra);
}

// ───────────────────────── Goals ─────────────────────────

export async function saveGoal(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const id = str(fd, "id");
    const title = reqStr(fd, "title", "Title");
    const description = optStr(fd, "description");
    const dueRaw = str(fd, "dueDate");
    const dueDate = dueRaw ? parseDate(dueRaw) : null;
    if (dueRaw && !dueDate) throw new UserError("Please enter a valid due date.");
    const weight = Math.round(Number(str(fd, "weight") || 1));
    if (!Number.isFinite(weight) || weight < 1 || weight > 10) throw new UserError("Weight must be a whole number between 1 and 10.");

    if (id) {
      const goal = await db.goal.findFirst({ where: { id, companyId: s.companyId } });
      if (!goal) throw new UserError("Goal not found.");
      if (goal.employeeId !== s.employeeId && !(await canManage(s, goal.employeeId))) throw new UserError("You do not have permission to edit this goal.");
      await db.goal.update({ where: { id }, data: { title, description, dueDate, weight } });
      if (goal.employeeId !== s.employeeId) {
        await audit(s, "UPDATE", "Goal", id, `Updated goal "${title}"`);
        await notifyEmployees([goal.employeeId], { title: "A goal of yours was updated", body: `${s.name} updated "${title}".`, link: "/performance?tab=goals" });
      }
      refresh();
      return "Goal updated";
    }

    const targetId = str(fd, "employeeId") || myEmployeeId(s);
    const own = targetId === s.employeeId;
    if (!own && !(await canManage(s, targetId))) throw new UserError("You can only assign goals to people in your team.");
    const target = await db.employee.findFirst({ where: { id: targetId, companyId: s.companyId }, select: { id: true, firstName: true, lastName: true } });
    if (!target) throw new UserError("Employee not found.");
    const goal = await db.goal.create({ data: { companyId: s.companyId, employeeId: target.id, title, description, dueDate, weight, createdByName: s.name } });
    if (!own) {
      await audit(s, "CREATE", "Goal", goal.id, `Assigned goal "${title}" to ${fullName(target)}`);
      await notifyEmployees([target.id], {
        title: "New goal assigned to you", body: `${s.name} assigned you "${title}"${dueDate ? `, due ${fmtDate(dueDate)}` : ""}.`, link: "/performance?tab=goals", type: "ACTION",
      });
    }
    refresh();
    return own ? "Goal added" : `Goal assigned to ${fullName(target)}`;
  });
}

async function loadEditableGoal(id: string) {
  const s = await requireSession();
  const goal = await db.goal.findFirst({ where: { id, companyId: s.companyId } });
  if (!goal) throw new UserError("Goal not found.");
  const own = goal.employeeId === s.employeeId;
  if (!own && !(await canManage(s, goal.employeeId))) throw new UserError("You do not have permission to change this goal.");
  return { s, goal, own };
}

export async function updateGoalProgress(id: string, value: number): Promise<ActionResult> {
  return act(async () => {
    const { s, goal, own } = await loadEditableGoal(id);
    if (goal.status === "CANCELLED") throw new UserError("This goal was cancelled. Reopen it before updating progress.");
    const progress = Math.round(Number(value));
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) throw new UserError("Progress must be between 0 and 100.");
    const status = goalStatusFor(progress);
    await db.goal.update({ where: { id }, data: { progress, status } });
    if (!own) await notifyEmployees([goal.employeeId], { title: "Goal progress updated", body: `${s.name} set "${goal.title}" to ${progress}%.`, link: "/performance?tab=goals" });
    refresh();
    return status === "COMPLETED" ? "Goal completed" : `Progress saved (${progress}%)`;
  });
}

export async function cancelGoal(id: string): Promise<ActionResult> {
  return act(async () => {
    const { s, goal, own } = await loadEditableGoal(id);
    if (goal.status === "CANCELLED") throw new UserError("This goal is already cancelled.");
    await db.goal.update({ where: { id }, data: { status: "CANCELLED" } });
    if (!own) {
      await audit(s, "UPDATE", "Goal", id, `Cancelled goal "${goal.title}"`);
      await notifyEmployees([goal.employeeId], { title: "A goal of yours was cancelled", body: `${s.name} cancelled "${goal.title}".`, link: "/performance?tab=goals" });
    }
    refresh();
    return "Goal cancelled";
  });
}

export async function reopenGoal(id: string): Promise<ActionResult> {
  return act(async () => {
    const { goal } = await loadEditableGoal(id);
    if (goal.status !== "CANCELLED") throw new UserError("Only cancelled goals can be reopened.");
    await db.goal.update({ where: { id }, data: { status: goalStatusFor(goal.progress) } });
    refresh();
    return "Goal reopened";
  });
}

export async function deleteGoal(id: string): Promise<ActionResult> {
  return act(async () => {
    const { s, goal, own } = await loadEditableGoal(id);
    await db.goal.deleteMany({ where: { id, companyId: s.companyId } });
    if (!own) await audit(s, "DELETE", "Goal", id, `Deleted goal "${goal.title}"`);
    refresh();
    return "Goal deleted";
  });
}

// ───────────────────────── Review cycles ─────────────────────────

export async function saveCycle(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const id = str(fd, "id");
    const name = reqStr(fd, "name", "Name");
    const periodStart = parseDate(str(fd, "periodStart"));
    const periodEnd = parseDate(str(fd, "periodEnd"));
    const dueDate = parseDate(str(fd, "dueDate"));
    if (!periodStart || !periodEnd || !dueDate) throw new UserError("Please fill in the period start, period end and due date.");
    if (periodEnd < periodStart) throw new UserError("The period end must be on or after the period start.");
    if (dueDate < periodStart) throw new UserError("The due date cannot be before the review period starts.");
    if (id) {
      const existing = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
      if (!existing) throw new UserError("Review cycle not found.");
      if (existing.status === "CLOSED") throw new UserError("A closed cycle can no longer be edited.");
      if (existing.status === "ACTIVE") await db.reviewCycle.update({ where: { id }, data: { name, dueDate } });
      else await db.reviewCycle.update({ where: { id }, data: { name, periodStart, periodEnd, dueDate } });
      await audit(s, "UPDATE", "ReviewCycle", id, `Updated review cycle ${name}`);
      refresh(`/performance/cycles/${id}`);
      return "Cycle updated";
    }
    const cycle = await db.reviewCycle.create({ data: { companyId: s.companyId, name, periodStart, periodEnd, dueDate } });
    await audit(s, "CREATE", "ReviewCycle", cycle.id, `Created review cycle ${name}`);
    refresh();
    return "Cycle created as a draft. Launch it when you are ready.";
  });
}

export async function deleteCycle(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const cycle = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
    if (!cycle) throw new UserError("Review cycle not found.");
    if (cycle.status !== "DRAFT") throw new UserError("Only draft cycles can be deleted. Close the cycle instead.");
    await db.reviewCycle.delete({ where: { id } });
    await audit(s, "DELETE", "ReviewCycle", id, `Deleted draft review cycle ${cycle.name}`);
    refresh();
    return "Cycle deleted";
  });
}

export async function launchCycle(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const cycle = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
    if (!cycle) throw new UserError("Review cycle not found.");
    if (cycle.status !== "DRAFT") throw new UserError("This cycle has already been launched.");
    const employees = await db.employee.findMany({
      where: { companyId: s.companyId, status: { in: ["ACTIVE", "PROBATION"] }, joinDate: { lte: cycle.periodEnd } },
      select: { id: true, managerId: true },
    });
    if (employees.length === 0) throw new UserError("No active employees joined before the end of this review period, so there is nobody to review.");
    await db.$transaction([
      db.review.createMany({
        data: employees.map((e) => ({ companyId: s.companyId, cycleId: cycle.id, employeeId: e.id, reviewerId: e.managerId })),
        skipDuplicates: true,
      }),
      db.reviewCycle.update({ where: { id: cycle.id }, data: { status: "ACTIVE" } }),
    ]);
    await notifyEmployees(employees.map((e) => e.id), {
      title: `Performance review started: ${cycle.name}`,
      body: `Please complete your self-assessment by ${fmtDate(cycle.dueDate)}.`,
      link: "/performance?tab=reviews", type: "ACTION",
    });
    await audit(s, "UPDATE", "ReviewCycle", cycle.id, `Launched review cycle ${cycle.name} for ${employees.length} employees`);
    refresh(`/performance/cycles/${id}`);
    return `Cycle launched for ${employees.length} employee${employees.length === 1 ? "" : "s"}`;
  });
}

export async function closeCycle(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const cycle = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
    if (!cycle) throw new UserError("Review cycle not found.");
    if (cycle.status !== "ACTIVE") throw new UserError("Only an active cycle can be closed.");
    await db.reviewCycle.update({ where: { id }, data: { status: "CLOSED" } });
    await audit(s, "UPDATE", "ReviewCycle", id, `Closed review cycle ${cycle.name}`);
    refresh(`/performance/cycles/${id}`);
    return "Cycle closed. Reviews are now read-only.";
  });
}

export async function sendCycleReminders(id: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const cycle = await db.reviewCycle.findFirst({ where: { id, companyId: s.companyId } });
    if (!cycle) throw new UserError("Review cycle not found.");
    if (cycle.status !== "ACTIVE") throw new UserError("Reminders can only be sent for an active cycle.");
    const pending = await db.review.findMany({
      where: { cycleId: id, companyId: s.companyId, status: { in: ["PENDING_SELF", "PENDING_MANAGER"] } },
      select: { employeeId: true, reviewerId: true, status: true },
    });
    const selfIds = pending.filter((r) => r.status === "PENDING_SELF").map((r) => r.employeeId);
    const reviewerIds = [...new Set(pending.filter((r) => r.status === "PENDING_MANAGER" && r.reviewerId).map((r) => r.reviewerId!))];
    if (selfIds.length === 0 && reviewerIds.length === 0) throw new UserError("Nobody has anything pending in this cycle.");
    await notifyEmployees(selfIds, {
      title: `Reminder: complete your self-assessment`, body: `${cycle.name} is due on ${fmtDate(cycle.dueDate)}.`, link: "/performance?tab=reviews", type: "ACTION",
    });
    await notifyEmployees(reviewerIds, {
      title: `Reminder: team reviews are waiting for you`, body: `${cycle.name} is due on ${fmtDate(cycle.dueDate)}.`, link: "/performance?tab=give", type: "ACTION",
    });
    await audit(s, "UPDATE", "ReviewCycle", id, `Sent reminders for ${cycle.name} (${selfIds.length} employees, ${reviewerIds.length} reviewers)`);
    return `Reminders sent to ${selfIds.length} employee${selfIds.length === 1 ? "" : "s"} and ${reviewerIds.length} reviewer${reviewerIds.length === 1 ? "" : "s"}`;
  });
}

// ───────────────────────── Reviews ─────────────────────────

export async function submitSelfReview(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const me = myEmployeeId(s);
    const review = await db.review.findFirst({ where: { id: str(fd, "id"), companyId: s.companyId }, include: { cycle: true } });
    if (!review || review.employeeId !== me) throw new UserError("Review not found.");
    if (review.cycle.status !== "ACTIVE") throw new UserError("This review cycle is not open for submissions.");
    if (review.status !== "PENDING_SELF") throw new UserError("You have already submitted this self-assessment.");
    const achievements = reqStr(fd, "achievements", "Key achievements");
    const selfComments = optStr(fd, "selfComments");
    const selfRating = readRating(fd, "selfRating", "Overall self rating");
    const competencies = COMPETENCIES.map((name, i) => ({ name, self: readRating(fd, `comp_${i}`, name), manager: null }));
    await db.review.update({
      where: { id: review.id },
      data: { achievements, selfComments, selfRating, competencies, status: "PENDING_MANAGER", submittedAt: new Date() },
    });
    const note = { title: `${s.name} submitted a self-assessment`, body: `${review.cycle.name} — the review is ready for your assessment.`, link: `/performance/reviews/${review.id}`, type: "ACTION" as const };
    if (review.reviewerId) await notifyEmployees([review.reviewerId], note);
    else await notifyAdmins(s.companyId, { ...note, body: `${review.cycle.name} — no reviewer is assigned, so an administrator needs to complete it.` }, s.userId);
    refresh(`/performance/reviews/${review.id}`);
    return "Self-assessment submitted";
  });
}

export async function completeReview(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const review = await db.review.findFirst({
      where: { id: str(fd, "id"), companyId: s.companyId },
      include: { cycle: true, employee: { select: { firstName: true, lastName: true } } },
    });
    if (!review) throw new UserError("Review not found.");
    const isReviewer = !!s.employeeId && review.reviewerId === s.employeeId;
    if (!isReviewer && !isAdmin(s)) throw new UserError("Only the assigned reviewer or an administrator can complete this review.");
    if (review.employeeId === s.employeeId) throw new UserError("You cannot complete your own review. Ask another administrator to do it.");
    if (review.cycle.status !== "ACTIVE") throw new UserError("This review cycle is not open.");
    if (review.status === "PENDING_SELF") throw new UserError("The employee has not submitted the self-assessment yet.");
    if (review.status !== "PENDING_MANAGER") throw new UserError("This review has already been completed.");
    const managerRating = readRating(fd, "managerRating", "Overall rating");
    const managerComments = reqStr(fd, "managerComments", "Comments");
    const improvementAreas = optStr(fd, "improvementAreas");
    const existing = parseCompetencies(review.competencies);
    const competencies = existing.map((c, i) => ({ name: c.name, self: c.self, manager: readRating(fd, `comp_${i}`, c.name) }));
    await db.review.update({
      where: { id: review.id },
      data: { managerRating, managerComments, improvementAreas, competencies, finalRating: managerRating, status: "COMPLETED", completedAt: new Date() },
    });
    await notifyEmployees([review.employeeId], {
      title: "Your performance review is complete", body: `${review.cycle.name} — final rating ${managerRating} / 5. Open it to read the feedback.`, link: `/performance/reviews/${review.id}`, type: "SUCCESS",
    });
    await audit(s, "UPDATE", "Review", review.id, `Completed ${review.cycle.name} review of ${fullName(review.employee)} (rating ${managerRating}/5)`);
    refresh(`/performance/reviews/${review.id}`);
    revalidatePath(`/performance/cycles/${review.cycleId}`);
    return "Review completed";
  });
}
