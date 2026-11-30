import { createClient } from "@flyee/auth/client";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * The mark of everything /protocolo shows (migration 0316, `filing_pulse`), for the page to follow ONE, the lawyer's
 * extension and the cases while it is open: the packages of the queue with what holds each, their filings and those of
 * the batches in course, the batches, and the ways the page offers. Asked by the browser straight to the database
 * under the person's own session. Null when it could not be read: the screen keeps what it has.
 */
export async function readFilingPulse(firmId: string): Promise<string | null> {
  if (typeof firmId !== "string" || !UUID.test(firmId)) return null;
  const { data, error } = await createClient().rpc("filing_pulse", { target_org: firmId });
  return error || typeof data !== "string" ? null : data;
}
