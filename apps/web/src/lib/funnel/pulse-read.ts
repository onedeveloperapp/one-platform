import { createClient } from "@flyee/auth/client";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The mark of what the Funil of an area shows (`funnel_pulse`, migration 0336): its cards, their history, the stages,
 * the reasons and the last message of each open card's conversation. Asked by the browser straight to the database
 * under the person's own session, never through the app's host. Null when it could not be read.
 */
export async function readFunnelPulse(firmId: string, areaId: string | null): Promise<string | null> {
  if (!UUID.test(firmId)) return null;
  const { data, error } = await createClient().rpc("funnel_pulse", {
    target_org: firmId,
    target_area: areaId && UUID.test(areaId) ? areaId : null,
  });
  return error || typeof data !== "string" ? null : data;
}
