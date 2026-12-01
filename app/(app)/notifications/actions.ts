"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { act } from "@/lib/action";
import { requireSession } from "@/lib/session";

export async function markAllRead() {
  return act(async () => {
    const s = await requireSession();
    await db.notification.updateMany({ where: { userId: s.userId, readAt: null }, data: { readAt: new Date() } });
    revalidatePath("/", "layout");
  });
}
