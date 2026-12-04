import SegmentsView, { type SegmentsState } from "./segments-view";

import { getMemberContext } from "@/lib/member/context";
import { loadMarketingTerm, loadPeopleNumbers, loadSegments } from "@/lib/people/read";

/**
 * /marketing/segmentos: the firm's marketing segments (migration 0134), which left Pessoas for Marketing with the
 * Funil (M7, round 5, the canvas agreed on 2026-12-04): the same segments, the same term and the same rules, read under
 * the person's own session.
 */
async function loadState(): Promise<SegmentsState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  try {
    const [numbers, segments, term, assurance] = await Promise.all([
      loadPeopleNumbers(context.supabase, context.firm.id),
      loadSegments(context.supabase, context.firm.id).catch(() => null),
      loadMarketingTerm(context.supabase, context.firm.id),
      context.supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (!term) return { kind: "error" };
    return {
      kind: "ready",
      numbers,
      segments,
      term,
      factor:
        assurance.data?.currentLevel === "aal2" ? "ok" : assurance.data?.nextLevel === "aal2" ? "challenge" : "missing",
    };
  } catch {
    return { kind: "error" };
  }
}

export default async function SegmentsPage() {
  return <SegmentsView state={await loadState()} />;
}
