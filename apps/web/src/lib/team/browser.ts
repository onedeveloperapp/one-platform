import { mimeOf, uploadToSignedUrl } from "@/lib/files/browser-upload";
import { dropTeamUpload, readAdmissionDocument, startTeamUpload } from "@/lib/team/actions";
import type { AdmissionRead } from "@/lib/team/admission-reading";

/**
 * How the document of an admission leaves the browser (migration 0322): the reservation, the bytes straight to
 * storage, then ONE's reading of it for the panel. The file is kept (`fileId`) also when ONE could not read it, so an
 * admission filled by hand still keeps it with the person; one the backend refused on its bytes is not.
 */
export type AdmissionSent =
  | { ok: true; fileId: string; read: AdmissionRead }
  | { ok: false; code: string; fileId: string | null };

/** What the backend refused on the file's own bytes: nothing of it was kept. */
const FILE_REFUSED = ["type_not_allowed", "too_large", "invalid_size", "not_uploaded", "rejected", "not_found"];

export async function sendAdmissionDocument(file: File): Promise<AdmissionSent> {
  const mime = mimeOf(file);
  const started = await startTeamUpload({ name: file.name, mime, bytes: file.size });
  if (!started.ok) return { ok: false, code: started.code, fileId: null };
  const uploaded = await uploadToSignedUrl({
    storagePath: started.storagePath,
    uploadToken: started.uploadToken,
    file,
    contentType: mime,
  });
  if (!uploaded) return { ok: false, code: "not_uploaded", fileId: null };
  const read = await readAdmissionDocument({ fileId: started.fileId });
  if (read.ok) return { ok: true, fileId: started.fileId, read: read.read };
  return { ok: false, code: read.code, fileId: FILE_REFUSED.includes(read.code) ? null : started.fileId };
}

/** A document the panel read and never saved goes, when it is closed or another is sent in its place. */
export function dropUnsavedTeam(fileId: string | null | undefined): void {
  if (fileId) void dropTeamUpload(fileId);
}
