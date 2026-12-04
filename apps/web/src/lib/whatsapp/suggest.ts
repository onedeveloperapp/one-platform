import { firstNameOf } from "@/lib/cases/cases";
import { maskIdentifiers } from "@/lib/cases/drafts";

/**
 * "Sugerir" (migration 0328, `atendimento.sugestao`): ONE writes the answer a person of the firm reads, changes and
 * sends. Pure: what the database gives to read (`conversation_suggest_context`) and what the model is given of it, each
 * text with every e-mail, CPF, CEP and telephone taken out, as ONE's own answers are (`modelInput`).
 */

export const SUGGEST_TASK = "atendimento.sugestao";

export type SuggestContext = {
  orgId: string;
  firm: string;
  contact: string | null;
  case: { seq: number | null; status: string | null; incident: string | null } | null;
  messages: { who: "client" | "one" | "firm"; kind: string; text: string }[];
  notes: string[];
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

/** The database's answer as the action reads it; null when it is not one (a conversation not found, a refusal). */
export function suggestContextOf(raw: unknown): SuggestContext | null {
  const value = (raw ?? null) as Record<string, unknown> | null;
  if (!value || value.ok !== true || typeof value.org_id !== "string" || typeof value.firm !== "string") return null;
  const found = (value.case ?? null) as Record<string, unknown> | null;
  return {
    orgId: value.org_id,
    firm: value.firm,
    contact: text(value.contact),
    case: found
      ? {
          seq: typeof found.seq === "number" ? found.seq : null,
          status: text(found.status),
          incident: text(found.incident),
        }
      : null,
    messages: (Array.isArray(value.messages) ? value.messages : []).flatMap((item) => {
      const message = (item ?? {}) as Record<string, unknown>;
      const who = message.who === "client" || message.who === "one" ? message.who : "firm";
      return [{ who, kind: typeof message.kind === "string" ? message.kind : "text", text: text(message.text) ?? "" }];
    }),
    notes: (Array.isArray(value.notes) ? value.notes : []).flatMap((note) => (text(note) ? [note as string] : [])),
  };
}

const AUTHOR: Record<SuggestContext["messages"][number]["who"], string> = {
  client: "cliente",
  one: "ONE",
  firm: "escritório",
};

/** What the model reads: the firm, the client's first name, their case, the conversation and the team's notes. */
export function suggestInput(context: SuggestContext): Record<string, unknown> {
  return {
    escritorio: context.firm,
    cliente: firstNameOf(context.contact ?? "") || null,
    caso: context.case
      ? { numero: context.case.seq, etapa: context.case.status, problema: context.case.incident }
      : null,
    mensagens: context.messages.map((message) => ({
      quem: AUTHOR[message.who],
      tipo: message.kind,
      texto: maskIdentifiers(message.text).slice(0, 2000),
    })),
    notas: context.notes.map((note) => maskIdentifiers(note).slice(0, 2000)),
  };
}

/** The suggestion as the composer takes it: the model's text, trimmed, within what one message carries. */
export function suggestionOf(output: Record<string, unknown>): string | null {
  const written = typeof output.resposta === "string" ? output.resposta.trim() : "";
  return written ? written.slice(0, 1500) : null;
}
