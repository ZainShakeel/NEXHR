import { db } from "./db";
import { UserError } from "./action";
import type { Session } from "./session";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

/**
 * Saves an uploaded <input type="file" name=...> into the database and returns its id (or null when no file was chosen).
 * Show / download it with fileUrl(id). `ownerEmployeeId` lets that employee (and their managers / HR) open it.
 */
export async function saveUpload(
  s: Pick<Session, "companyId" | "name"> | { companyId: string; name?: string },
  file: FormDataEntryValue | null,
  opts: { ownerEmployeeId?: string | null; isPublic?: boolean; accept?: RegExp } = {},
): Promise<string | null> {
  if (!file || typeof file === "string" || file.size === 0) return null;
  if (file.size > MAX_FILE_BYTES) throw new UserError("File is too large (maximum 5 MB).");
  if (opts.accept && !opts.accept.test(file.type)) throw new UserError("This file type is not allowed.");
  const data = Buffer.from(await file.arrayBuffer());
  const saved = await db.storedFile.create({
    data: {
      companyId: s.companyId, name: file.name.slice(0, 200), mimeType: file.type || "application/octet-stream", size: file.size, data,
      isPublic: opts.isPublic ?? false, ownerEmployeeId: opts.ownerEmployeeId ?? null, uploadedByName: s.name ?? null,
    },
    select: { id: true },
  });
  return saved.id;
}
export const fileUrl = (id: string | null | undefined) => (id ? `/api/files/${id}` : null);
export async function deleteFile(id: string | null | undefined, companyId: string) {
  if (id) await db.storedFile.deleteMany({ where: { id, companyId } });
}
