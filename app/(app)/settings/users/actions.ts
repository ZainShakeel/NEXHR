"use server";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act, reqStr, UserError, type ActionResult } from "@/lib/action";
import { assertAdmin } from "@/lib/permissions";
import { appUrl, audit, notifyUsers, sendMail } from "@/lib/notify";
import { generatePassword } from "@/lib/employees";
import { humanize } from "@/lib/format";

const ASSIGNABLE: Role[] = ["EMPLOYEE", "MANAGER", "HR_ADMIN", "OWNER"];
const isPrivileged = (r: Role) => r === "OWNER" || r === "HR_ADMIN";

/** Loads a user of the caller's own company (never trust the id from the client). */
async function targetUser(companyId: string, userId: string) {
  const u = await db.user.findFirst({ where: { id: userId, companyId } });
  if (!u) throw new UserError("User not found.");
  return u;
}
const activeOwners = (companyId: string) => db.user.count({ where: { companyId, role: "OWNER", isActive: true } });

export async function changeUserRole(userId: string, role: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    if (!ASSIGNABLE.includes(role as Role)) throw new UserError("Unknown role.");
    const next = role as Role;
    const u = await targetUser(s.companyId, userId);
    if (u.id === s.userId) throw new UserError("You cannot change your own role.");
    if (u.role === next) return "No change";
    if ((isPrivileged(u.role) || isPrivileged(next)) && s.role !== "OWNER") throw new UserError("Only the company owner can grant or revoke admin access.");
    if (u.role === "OWNER" && u.isActive && (await activeOwners(s.companyId)) <= 1) throw new UserError("A company must always have an owner. Transfer ownership to someone else first.");
    if (next === "OWNER") {
      if (!u.isActive) throw new UserError("Activate this account before transferring ownership to it.");
      // Ownership transfer: the new owner takes over and the current owner becomes an HR admin.
      await db.$transaction([
        db.user.update({ where: { id: u.id }, data: { role: "OWNER" } }),
        db.user.update({ where: { id: s.userId }, data: { role: "HR_ADMIN" } }),
      ]);
      await audit(s, "TRANSFER_OWNERSHIP", "User", u.id, `Transferred company ownership to ${u.name} (${u.email})`);
      await notifyUsers([u.id], { title: "You are now the company owner", body: `${s.name} transferred ownership of ${s.company.name} to you.`, link: "/settings/users", type: "INFO" });
      revalidatePath("/", "layout");
      return `Ownership transferred to ${u.name}. You are now an HR admin.`;
    }
    await db.user.update({ where: { id: u.id }, data: { role: next } });
    await audit(s, "UPDATE", "User", u.id, `Changed the role of ${u.name} from ${humanize(u.role)} to ${humanize(next)}`);
    await notifyUsers([u.id], { title: "Your access level changed", body: `Your role is now ${humanize(next)}.`, type: "INFO" });
    revalidatePath("/settings/users");
    return `${u.name} is now ${humanize(next)}`;
  });
}

export async function setUserActive(userId: string, active: boolean): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const u = await targetUser(s.companyId, userId);
    if (u.id === s.userId) throw new UserError("You cannot deactivate your own account.");
    if (isPrivileged(u.role) && s.role !== "OWNER") throw new UserError("Only the company owner can activate or deactivate an admin account.");
    if (!active && u.role === "OWNER" && u.isActive && (await activeOwners(s.companyId)) <= 1) throw new UserError("You cannot deactivate the only owner of the company.");
    await db.user.update({ where: { id: u.id }, data: { isActive: active } });
    await audit(s, active ? "ACTIVATE" : "DEACTIVATE", "User", u.id, `${active ? "Activated" : "Deactivated"} the login of ${u.name} (${u.email})`);
    revalidatePath("/settings/users");
    return active ? `${u.name} can sign in again` : `${u.name} can no longer sign in`;
  });
}

export async function resetUserPassword(userId: string): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const u = await targetUser(s.companyId, userId);
    if (u.id === s.userId) throw new UserError("Change your own password from your account page.");
    if (isPrivileged(u.role) && s.role !== "OWNER") throw new UserError("Only the company owner can reset an admin's password.");
    const password = generatePassword();
    await db.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true, resetToken: null, resetExpiresAt: null } });
    await sendMail({
      to: u.email, companyId: s.companyId, subject: "Your NexHR password was reset",
      text: `Hi ${u.name},\n\n${s.name} reset your NexHR password.\n\nTemporary password: ${password}\n\nSign in at ${appUrl("/login")} - you will be asked to choose a new password straight away.`,
    });
    await audit(s, "RESET_PASSWORD", "User", u.id, `Reset the password of ${u.name} (${u.email})`);
    revalidatePath("/settings/users");
    return { message: "Password reset", data: { name: u.name, email: u.email, password } };
  });
}

export async function inviteUser(_: ActionResult | null, fd: FormData): Promise<ActionResult> {
  return act(async () => {
    const s = await assertAdmin();
    const name = reqStr(fd, "name", "Name");
    const email = reqStr(fd, "email", "E-mail").toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new UserError("Please enter a valid e-mail address.");
    const role = reqStr(fd, "role", "Role") as Role;
    if (!(["EMPLOYEE", "MANAGER", "HR_ADMIN"] as Role[]).includes(role)) throw new UserError("Unknown role.");
    if (role === "HR_ADMIN" && s.role !== "OWNER") throw new UserError("Only the company owner can invite another admin.");
    if (await db.user.findUnique({ where: { email }, select: { id: true } })) throw new UserError("An account with this e-mail already exists.");
    const password = generatePassword();
    const user = await db.user.create({ data: { companyId: s.companyId, name, email, role, passwordHash: await bcrypt.hash(password, 10), mustChangePassword: true } });
    await sendMail({
      to: email, companyId: s.companyId, subject: `You have been invited to ${s.company.name} on NexHR`,
      text: `Hi ${name},\n\n${s.name} invited you to the ${s.company.name} workspace on NexHR as ${humanize(role)}.\n\nSign in at ${appUrl("/login")}\nE-mail: ${email}\nTemporary password: ${password}\n\nYou will be asked to choose a new password when you first sign in.`,
    });
    await audit(s, "CREATE", "User", user.id, `Invited ${name} (${email}) as ${humanize(role)}`);
    revalidatePath("/settings/users");
    return { message: `Invitation sent to ${email}`, data: { name, email, password } };
  });
}
