import { mimeOf, uploadToSignedUrl } from "@/lib/files/browser-upload";
import { type PayrollReadAnswer, readPayrollReport, startPayrollUpload } from "@/lib/team/payroll-actions";

/**
 * How the accountant's report of a month leaves the browser (migration 0323): the reservation, the bytes straight to
 * storage, then ONE's reading of it, which the database keeps as the open month's lines.
 */
export async function sendPayrollReport(file: File, month: string): Promise<PayrollReadAnswer> {
  const mime = mimeOf(file);
  const started = await startPayrollUpload({ name: file.name, mime, bytes: file.size });
  if (!started.ok) return { ok: false, code: started.code };
  const uploaded = await uploadToSignedUrl({
    storagePath: started.storagePath,
    uploadToken: started.uploadToken,
    file,
    contentType: mime,
  });
  if (!uploaded) return { ok: false, code: "not_uploaded" };
  return readPayrollReport({ fileId: started.fileId, month });
}
