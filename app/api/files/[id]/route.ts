import { db } from "@/lib/db";
import { getPlatformSession, getSession } from "@/lib/session";
import { canView, isAdmin } from "@/lib/permissions";

/** Serves an uploaded file. Public files need no session; otherwise HR/admins, the owning employee, or their managers. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const f = await db.storedFile.findUnique({ where: { id } });
  if (!f) return new Response("Not found", { status: 404 });
  if (!f.isPublic) {
    const s = await getSession();
    const platform = s ? null : await getPlatformSession();
    if (!s && !platform) return new Response("Unauthorized", { status: 401 });
    if (s) {
      if (s.companyId !== f.companyId) return new Response("Not found", { status: 404 });
      const allowed = isAdmin(s) || (f.ownerEmployeeId ? await canView(s, f.ownerEmployeeId) : true);
      if (!allowed) return new Response("Forbidden", { status: 403 });
    }
  }
  const download = new URL(req.url).searchParams.has("download");
  const inline = /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(f.mimeType) && !download;
  return new Response(new Uint8Array(f.data), {
    headers: {
      "Content-Type": inline ? f.mimeType : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${encodeURIComponent(f.name)}"`,
      "Cache-Control": f.isPublic ? "public, max-age=3600" : "private, max-age=0, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
