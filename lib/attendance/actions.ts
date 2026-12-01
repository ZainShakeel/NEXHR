"use server";
import { revalidatePath } from "next/cache";
import { act, type ActionResult } from "@/lib/action";
import { requireSession } from "@/lib/session";
import { checkIn, checkOut } from "./engine";

type Coords = { lat?: number | null; lng?: number | null; workMode?: string | null };
const coord = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : null);

function refresh() {
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
}

/** Check the signed-in employee in (called by the punch card). */
export async function punchIn(input: Coords): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const mode = input?.workMode === "REMOTE" || input?.workMode === "ONSITE" ? input.workMode : null;
    const r = await checkIn(s, { lat: coord(input?.lat), lng: coord(input?.lng), workMode: mode });
    refresh();
    return r.message;
  });
}

/** Check the signed-in employee out. */
export async function punchOut(input: Coords): Promise<ActionResult> {
  return act(async () => {
    const s = await requireSession();
    const r = await checkOut(s, { lat: coord(input?.lat), lng: coord(input?.lng) });
    refresh();
    return r.message;
  });
}
