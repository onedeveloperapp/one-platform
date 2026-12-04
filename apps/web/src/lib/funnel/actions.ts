"use server";

import { revalidatePath } from "next/cache";

import { cardDetailOf, type FunnelCardDetail } from "@/lib/funnel/funnel";
import { getMemberContext } from "@/lib/member/context";

/**
 * What a person does on the Funil (migration 0336), each through its database function, which checks who may, keeps
 * the card's history and records the act: move a card of an area (never the module's, which ONE moves), mark it lost
 * with a reason, take back a move ONE read, answer a suggestion, give a card's value, save an area's stages.
 */

export type FunnelResult =
  | { ok: true; code: string }
  | { ok: false; code: string; field?: string; position?: number; stageId?: string; cards?: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

async function call(name: string, args: Record<string, unknown>): Promise<FunnelResult> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_signed_in" };
  const { data, error } = await context.supabase.rpc(name, args);
  if (error) return { ok: false, code: error.code === "42501" ? "not_allowed" : "failed" };
  const answer = (data ?? {}) as Record<string, unknown>;
  const code = typeof answer.code === "string" ? answer.code : "failed";
  if (answer.ok !== true) {
    return {
      ok: false,
      code,
      field: typeof answer.field === "string" ? answer.field : undefined,
      position: typeof answer.position === "number" ? answer.position : undefined,
      stageId: typeof answer.stage_id === "string" ? answer.stage_id : undefined,
      cards: typeof answer.cards === "number" ? answer.cards : undefined,
    };
  }
  revalidatePath("/marketing/funil");
  return { ok: true, code };
}

export async function moveFunnelCard(cardId: string, stageId: string): Promise<FunnelResult> {
  if (!isId(cardId) || !isId(stageId)) return { ok: false, code: "invalid_data" };
  return call("move_funnel_card", { target_card: cardId, target_stage: stageId });
}

/** Lost with one of the platform's reasons (by its words) or one of the firm's own (by its id). */
export async function loseFunnelCard(cardId: string, reason: { name?: string; id?: string }): Promise<FunnelResult> {
  if (!isId(cardId)) return { ok: false, code: "invalid_data" };
  return call("lose_funnel_card", {
    target_card: cardId,
    target_reason: reason.id ? null : String(reason.name ?? "").slice(0, 120) || null,
    target_reason_id: reason.id && isId(reason.id) ? reason.id : null,
  });
}

export async function undoFunnelMove(cardId: string): Promise<FunnelResult> {
  if (!isId(cardId)) return { ok: false, code: "invalid_data" };
  return call("undo_funnel_move", { target_card: cardId });
}

export async function answerFunnelSuggestion(cardId: string, accept: boolean): Promise<FunnelResult> {
  if (!isId(cardId)) return { ok: false, code: "invalid_data" };
  return call("answer_funnel_suggestion", { target_card: cardId, target_accept: accept === true });
}

/** The value proposed of a card out of the module, in cents; null takes it out. */
export async function setFunnelValue(cardId: string, valueCents: number | null): Promise<FunnelResult> {
  if (!isId(cardId)) return { ok: false, code: "invalid_data" };
  const cents = valueCents === null ? null : Math.round(Number(valueCents));
  if (cents !== null && (!Number.isFinite(cents) || cents < 0))
    return { ok: false, code: "invalid_data", field: "value" };
  return call("set_funnel_value", { target_card: cardId, target_cents: cents });
}

export type StageInput = { id?: string | null; name?: string; rule?: string };

/**
 * An area's stages in their order, ONE's by their id alone and the firm's with their name and line; where a stage
 * taken out has cards, `moves` says where they go; the firm's own reasons, by name.
 */
export async function saveFunnelStages(
  areaId: string,
  stages: StageInput[],
  moves: Record<string, string>,
  reasons: string[],
): Promise<FunnelResult> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_signed_in" };
  if (!isId(areaId) || !Array.isArray(stages)) return { ok: false, code: "invalid_data" };
  return call("save_funnel_stages", {
    target_org: context.firm.id,
    target_area: areaId,
    target_stages: stages
      .slice(0, 12)
      .map((stage) =>
        isId(stage.id)
          ? { id: stage.id, name: stage.name ?? null, rule: stage.rule ?? null }
          : { name: stage.name ?? "", rule: stage.rule ?? "" },
      ),
    target_moves: Object.fromEntries(Object.entries(moves ?? {}).filter(([from, to]) => isId(from) && isId(to))),
    target_reasons: (Array.isArray(reasons) ? reasons : []).slice(0, 20).map((reason) => String(reason).slice(0, 60)),
  });
}

/** One card's facts, history and tasks, for its panel. */
export async function readFunnelCard(cardId: string): Promise<FunnelCardDetail | null> {
  if (!isId(cardId)) return null;
  const context = await getMemberContext();
  if (!context?.firm) return null;
  const { data, error } = await context.supabase.rpc("funnel_card_detail", { target_card: cardId });
  return error ? null : cardDetailOf(data);
}
