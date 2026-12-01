import { isRedirectError } from "next/dist/client/components/redirect-error";

/** Every server action returns this. `ok:false` shows `error`; `ok:true` may show `message`. */
export type ActionResult = { ok: boolean; error?: string; message?: string; data?: unknown };

/** Throw inside an action to show a friendly message to the user. */
export class UserError extends Error {}

/**
 * Wrap the body of every server action:
 *   export async function saveThing(_: ActionResult | null, fd: FormData) {
 *     return act(async () => { const s = await assertAdmin(); ...; revalidatePath("/x"); return "Saved"; });
 *   }
 * Return a string to use it as the success message.
 */
export async function act(fn: () => Promise<void | string | { message?: string; data?: unknown }>): Promise<ActionResult> {
  try {
    const r = await fn();
    if (typeof r === "string") return { ok: true, message: r };
    return { ok: true, ...(r ?? {}) };
  } catch (e) {
    if (isRedirectError(e)) throw e;
    if (e instanceof UserError) return { ok: false, error: e.message };
    const code = (e as { code?: string })?.code;
    if (code === "P2002") return { ok: false, error: "A record with the same value already exists." };
    if (code === "P2003") return { ok: false, error: "This record is in use and cannot be removed." };
    if (code === "P2025") return { ok: false, error: "Record not found." };
    console.error("[action]", e);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

// ── FormData readers ──
export const str = (fd: FormData, k: string) => { const v = fd.get(k); return typeof v === "string" ? v.trim() : ""; };
export const optStr = (fd: FormData, k: string) => str(fd, k) || null;
export function reqStr(fd: FormData, k: string, label?: string) {
  const v = str(fd, k);
  if (!v) throw new UserError(`${label ?? k} is required.`);
  return v;
}
export function numOf(fd: FormData, k: string, fallback = 0) {
  const v = str(fd, k);
  if (v === "") return fallback;
  const n = Number(v.replace(/,/g, ""));
  if (isNaN(n)) throw new UserError(`${k} must be a number.`);
  return n;
}
export const optNum = (fd: FormData, k: string) => (str(fd, k) === "" ? null : numOf(fd, k));
export const bool = (fd: FormData, k: string) => { const v = fd.get(k); return v === "on" || v === "true" || v === "1"; };
