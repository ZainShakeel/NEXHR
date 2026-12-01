import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@prisma/client";
import { db } from "./db";

const COOKIE = "nexhr_session";
const MAX_AGE = 60 * 60 * 24 * 7;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s && process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET is not set");
  return new TextEncoder().encode(s || "dev-insecure-secret");
}

export async function createSession(userId: string) {
  const token = await new SignJWT({ uid: userId }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${MAX_AGE}s`).sign(secret());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: MAX_AGE });
}
export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export interface Session {
  userId: string;
  name: string;
  email: string;
  role: Role;
  /** Present for every tenant user */
  companyId: string;
  /** The user's own employee record (null for an owner without one) */
  employeeId: string | null;
  mustChangePassword: boolean;
  company: { id: string; name: string; slug: string; timezone: string; currency: string; status: string; logoUrl: string | null };
}
export interface PlatformSession { userId: string; name: string; email: string; role: "SUPER_ADMIN" }

const loadUser = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  let uid: string;
  try {
    uid = String((await jwtVerify(token, secret())).payload.uid);
  } catch { return null; }
  const user = await db.user.findUnique({
    where: { id: uid },
    include: {
      employee: { select: { id: true } },
      company: { select: { id: true, name: true, slug: true, timezone: true, currency: true, status: true, logoUrl: true } },
    },
  });
  return user && user.isActive ? user : null;
});

/** Tenant session or null. Verified against the database on every request. */
export async function getSession(): Promise<Session | null> {
  const u = await loadUser();
  if (!u || u.role === "SUPER_ADMIN" || !u.company) return null;
  return {
    userId: u.id, name: u.name, email: u.email, role: u.role, companyId: u.company.id,
    employeeId: u.employee?.id ?? null, mustChangePassword: u.mustChangePassword, company: u.company,
  };
}
/** Use at the top of every tenant page / action. Redirects to /login when signed out. */
export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.company.status === "SUSPENDED" || s.company.status === "CANCELLED") redirect("/suspended");
  return s;
}
export async function getPlatformSession(): Promise<PlatformSession | null> {
  const u = await loadUser();
  if (!u || u.role !== "SUPER_ADMIN") return null;
  return { userId: u.id, name: u.name, email: u.email, role: "SUPER_ADMIN" };
}
export async function requirePlatform(): Promise<PlatformSession> {
  const s = await getPlatformSession();
  if (!s) redirect("/login");
  return s;
}
