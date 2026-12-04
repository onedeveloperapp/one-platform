import "server-only";

import { providerReadiness, runFirmTask } from "@/lib/ai/executor";
import { maskIdentifiers } from "@/lib/cases/drafts";
import { candidateKey, FUNNEL_TASK, readFunnelOutput } from "@/lib/funnel/funnel";
import type { Sweep } from "@/lib/jobs/schedule";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * ONE follows the firm's conversations into the Funil (migration 0336): each conversation with a message ONE did not
 * follow is claimed (`funnel_due`), its card opened, named and moved by what ONE records of it (the intake, the alert,
 * the area's triage, the case that opened) in the database (`follow_funnel_conversation`); where the area has stages of
 * the firm's own ahead of the card and the person wrote since ONE last read, ONE reads the last messages with the line
 * of each of those stages (`atendimento.funil`) and records what it read (`record_funnel_reading`): a stage with the
 * words that show it, moved at once or suggested as the firm says (`move_funnel_card`), or nothing. Never throws for
 * a conversation: one that fails is followed again at its next message.
 */

type Due = { conversation_id: string; claim: number };
type Follow = {
  ok?: boolean;
  code?: string;
  card_id?: string;
  org_id?: string;
  stage?: string;
  candidates?: { id: string; name: string; rule: string }[];
  read?: boolean;
  until?: string | null;
};

/** How many of the last messages ONE reads: enough for the fact of a stage, never the whole history. */
const READ_MESSAGES = 30;

async function readConversation(
  service: SupabaseClient,
  conversationId: string,
  until: string | null,
): Promise<{ quem: string; texto: string }[] | null> {
  let query = service
    .from("wa_messages")
    .select("direction, kind, body, by_one, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(READ_MESSAGES);
  if (until) query = query.lte("created_at", until);
  const { data, error } = await query;
  if (error) return null;
  return ((data ?? []) as { direction: string; kind: string; body: string | null; by_one: boolean | null }[])
    .reverse()
    .map((message) => ({
      quem: message.direction === "in" ? "pessoa" : message.by_one ? "one" : "escritorio",
      texto: message.body ? maskIdentifiers(message.body).slice(0, 1500) : `[${message.kind}]`,
    }));
}

/** ONE follows one claimed conversation. */
async function followOne(service: SupabaseClient, due: Due): Promise<"followed" | "read" | "moved" | "failed"> {
  const { data, error } = await service.rpc("follow_funnel_conversation", {
    target_conversation: due.conversation_id,
    target_claim: due.claim,
  });
  if (error) return "failed";
  const follow = (data ?? {}) as Follow;
  if (follow.ok !== true || follow.read !== true || !follow.card_id) return "followed";
  const candidates = Array.isArray(follow.candidates) ? follow.candidates : [];
  if (candidates.length === 0) return "followed";

  const orgId = follow.org_id;
  const messages = orgId ? await readConversation(service, due.conversation_id, follow.until ?? null) : null;
  if (!orgId || !messages || messages.length === 0) return "failed";
  const run = await runFirmTask({
    orgId,
    task: FUNNEL_TASK,
    input: {
      etapa_atual: follow.stage ?? "",
      etapas: candidates.map((stage, index) => ({ chave: candidateKey(index), nome: stage.name, quando: stage.rule })),
      mensagens: messages,
    },
    subject: { type: "funnel_card", id: follow.card_id },
    idempotencyKey: `funil:${follow.card_id}:${follow.until ?? due.claim}`,
  }).catch(() => null);
  if (!run || run.kind !== "finished") return "failed";
  const reading = readFunnelOutput(run.output, candidates);
  const { data: recorded, error: recordError } = await service.rpc("record_funnel_reading", {
    target_card: follow.card_id,
    target_stage: reading?.stageId ?? null,
    target_excerpt: reading?.excerpt ?? null,
    target_until: follow.until ?? null,
  });
  if (recordError) return "failed";
  const code = (recorded as { code?: string } | null)?.code;
  return code === "moved" || code === "suggested" ? "moved" : "read";
}

/** A round: the conversations ONE owes a look, until none is owed or the time is up. */
export async function followFunnel(service: SupabaseClient, until: number): Promise<Record<string, number>> {
  const counts: Record<string, number> = { followed: 0, read: 0, moved: 0, failed: 0 };
  const readiness = providerReadiness();
  const canRead = readiness.fake || Object.values(readiness.configured).some(Boolean);
  for (let turn = 0; turn < 10 && Date.now() < until; turn += 1) {
    const { data, error } = await service.rpc("funnel_due", { target_limit: 20 });
    if (error) throw new Error(`funnel_due failed: ${error.code ?? "unknown"}`);
    const due = (data ?? []) as Due[];
    if (due.length === 0) break;
    for (const item of due) {
      if (Date.now() >= until) break;
      // With no provider, the record still moves the cards; the reading waits for the next message.
      const outcome = canRead
        ? await followOne(service, item).catch(() => "failed" as const)
        : await service
            .rpc("follow_funnel_conversation", { target_conversation: item.conversation_id, target_claim: item.claim })
            .then(({ error: followError }) => (followError ? ("failed" as const) : ("followed" as const)));
      counts[outcome] += 1;
    }
  }
  return counts;
}

export const funnelSweeps: Sweep[] = [
  {
    // Whoever looks at the Funil waits on it: also while ONE is used, the database claims each conversation.
    key: "funnel",
    when: { every: 5 },
    // No `ai`: what ONE records moves the cards even while the provider waits; only the reading fails, and is
    // asked again at the person's next message.
    whileUsed: true,
    run: (service, until) => followFunnel(service, until),
  },
];
