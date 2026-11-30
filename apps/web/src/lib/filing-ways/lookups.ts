import "server-only";

import type { MappedScreen } from "@/lib/court-extension/capture";
import {
  checkLookupPlan,
  lookupFactsOf,
  type LookupPlan,
  type LookupPlanner,
  type ToFind,
} from "@/lib/court-robot/lookup";
import { type DoneAction, markRefused, type PathStep } from "@/lib/court-robot/plan";
import { aiLookupPlanner } from "@/lib/court-robot/planner";
import { supabaseFileStore } from "@/lib/files/store";
import type { ExtensionLookup, ExtensionLookupOwed, ExtensionSystem } from "@/lib/filing-ways/extension-protocol";
import { noteRefused, type ScreenFilingDeps, systemOf } from "@/lib/filing-ways/screen-filing";
import { settleFirmNotices } from "@/lib/notices/work";
import { takeBackFile } from "@flyee/documents/files";
import { measureFile } from "@flyee/documents/measure";
import { renderTextPdf, type TextBlock } from "@flyee/documents/text-pdf";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The backend's half of a lookup of a filing in the court's system by the lawyer's extension (migration 0314; the
 * owner, 2026-11-29): what the lawyer's extension may look up now, the lookup started under its claim with what it
 * looks for (the claimant's name and CPF, the day it went, the court's digits, which only the extension's own code
 * types and compares), the AI's reading of each screen (`consulta.tela`, the structure only), and what came of it,
 * the court's list kept as the receipt of a lawsuit found. Every write is a function of the database the service role
 * alone may call. Only ids, codes and counts leave this file.
 */

export type LookupDeps = ScreenFilingDeps & {
  /** The AI that reads a screen of a lookup; the platform's executor unless a test stands in. */
  lookupPlanner?: (orgId: string, lookupId: string) => LookupPlanner;
};

/** The AI reads at most this many screens of one lookup: a run that asks for more is stopped. */
export const LOOKUP_AI_SCREENS_MOST = 25;

const brasiliaMoment = (at: Date): string =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(
    at,
  );

const cnjOf = (digits: string): string =>
  `${digits.slice(0, 7)}-${digits.slice(7, 9)}.${digits.slice(9, 13)}.${digits.slice(13, 14)}.${digits.slice(14, 16)}.${digits.slice(16)}`;

const dayBr = (day: string): string => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;

/**
 * The receipt of a lawsuit ONE found in the court's system, as a PDF of the firm: what the court's list showed of it
 * in the lawyer's session, with its number and the day the court's list gives. The court's own receipt stays there.
 */
export function lookupReceiptBlocks(input: {
  system: string;
  number: string;
  day: string | null;
  at: Date;
  text: string;
}): TextBlock[] {
  const rows = [
    { label: "Sistema", value: input.system },
    { label: "Número do processo", value: cnjOf(input.number) },
    ...(input.day ? [{ label: "Dia que a lista do tribunal mostra", value: dayBr(input.day) }] : []),
    { label: "Lido na consulta ao tribunal em", value: brasiliaMoment(input.at) },
  ];
  const paragraphs = input.text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 100);
  return [
    { kind: "title", text: "Recibo de protocolo" },
    { kind: "fields", rows },
    { kind: "space" },
    { kind: "heading", text: "O que a consulta ao tribunal mostrou" },
    ...paragraphs.map((text): TextBlock => ({ kind: "paragraph", text })),
  ];
}

/** The filings the linked lawyer's extension may look up now, each at a system ONE knows; null when unread. */
export async function lookupsOwed(
  service: SupabaseClient,
  orgId: string,
  userId: string,
  systems: ReadonlyMap<string, ExtensionSystem>,
): Promise<ExtensionLookupOwed[] | null> {
  const { data, error } = await service.rpc("filing_lookups_owed", { target_org: orgId, target_person: userId });
  if (error) return null;
  return (
    (data ?? []) as {
      submission_id: string;
      system_key: string;
      case_seq: number | null;
      client: string | null;
      sent_at: string | null;
      unattended?: boolean | null;
    }[]
  ).flatMap((row) => {
    const system = systems.get(row.system_key);
    return system
      ? [
          {
            submissionId: row.submission_id,
            system,
            caseSeq: typeof row.case_seq === "number" ? row.case_seq : row.case_seq ? Number(row.case_seq) : null,
            client: String(row.client ?? "").trim(),
            sentAt: row.sent_at ?? null,
            // With no panel open only where the database says it may (0317): not after two such ends in a day.
            unattended: row.unattended === true,
          },
        ]
      : [];
  });
}

/** What a lookup looks for, for the runner that holds it; null for any other. */
async function toFindOf(service: SupabaseClient, lookupId: string, claim: number): Promise<ToFind | null> {
  const { data, error } = await service.rpc("filing_lookup_to_find", { target_lookup: lookupId, target_claim: claim });
  if (error) throw new Error("filing_lookup_to_find failed");
  return (data as ToFind | null) ?? null;
}

/**
 * The linked lawyer's extension starts looking up a filing it is owed: the lookup is theirs under its first claim,
 * with what it looks for.
 */
export async function startLookup(
  deps: LookupDeps,
  linked: { orgId: string; userId: string; linkId: string },
  submissionId: string,
): Promise<{ ok: true; lookup: ExtensionLookup } | { ok: false; code: string }> {
  const { service } = deps;
  const { data, error } = await service.rpc("start_filing_lookup", {
    target_submission: submissionId,
    target_person: linked.userId,
    target_link: linked.linkId,
  });
  if (error) return { ok: false, code: "unavailable" };
  const started = (data ?? {}) as { ok?: boolean; code?: string; lookup_id?: string; claim?: number };
  if (!started.ok || !started.lookup_id || typeof started.claim !== "number") {
    return { ok: false, code: started.code === "not_available" ? "not_available" : "not_found" };
  }
  const toFind = await toFindOf(service, started.lookup_id, started.claim);
  const system = toFind ? await systemOf(service, toFind.system_key) : null;
  if (!toFind || !system) return { ok: false, code: "not_working" };
  return {
    ok: true,
    lookup: {
      id: started.lookup_id,
      claim: started.claim,
      system,
      caseSeq: typeof toFind.case_seq === "number" ? toFind.case_seq : null,
      client:
        String(toFind.claimants[0]?.name ?? "")
          .trim()
          .split(/\s+/)[0] ?? "",
      facts: lookupFactsOf(toFind, (deps.now ?? (() => new Date()))()),
    },
  };
}

/** A lookup as its run reads it, with whose it is. */
export type LookupRow = {
  id: string;
  org_id: string;
  person_id: string | null;
  submission_id: string;
  system_key: string;
  status: string;
  claims: number;
};

export async function lookupRowOf(service: SupabaseClient, lookupId: string): Promise<LookupRow | null> {
  const { data, error } = await service
    .from("filing_lookups")
    .select("id, org_id, person_id, submission_id, system_key, status, claims")
    .eq("id", lookupId)
    .maybeSingle();
  if (error) throw new Error("filing_lookups read failed");
  const row = data as LookupRow | null;
  return row ? { ...row, claims: Number(row.claims) } : null;
}

/**
 * The AI reads a screen of a lookup (task `consulta.tela`): the structure the runner read, the facts by name. Only for
 * the lookup its runner holds, at most `LOOKUP_AI_SCREENS_MOST` screens of it.
 */
export async function planLookupScreen(
  deps: LookupDeps,
  input: { lookup: LookupRow; claim: number; frames: MappedScreen[]; done?: DoneAction[]; path?: PathStep[] },
): Promise<{ ok: true; plan: LookupPlan | null } | { ok: false; code: string }> {
  const { service } = deps;
  const { lookup } = input;
  if (lookup.claims !== input.claim || lookup.status !== "working") return { ok: false, code: "not_working" };
  const runs = await service
    .from("ai_runs")
    .select("id", { count: "exact", head: true })
    .eq("org_id", lookup.org_id)
    .eq("subject_type", "filing_lookup")
    .eq("subject_id", lookup.id);
  if (runs.error) return { ok: false, code: "unavailable" };
  if ((runs.count ?? 0) >= LOOKUP_AI_SCREENS_MOST) return { ok: false, code: "too_many_screens" };
  const [toFind, system] = await Promise.all([
    toFindOf(service, lookup.id, input.claim),
    systemOf(service, lookup.system_key),
  ]);
  if (!toFind || !system) return { ok: false, code: "not_working" };
  const facts = lookupFactsOf(toFind, (deps.now ?? (() => new Date()))());
  const planner = (deps.lookupPlanner ?? aiLookupPlanner)(lookup.org_id, lookup.id);
  const plan = await planner({
    sistema: system.name,
    fatos: facts.fatos,
    tela: input.frames,
    feito: input.done ?? [],
    percurso: input.path ?? [],
  });
  if (!plan) return { ok: true, plan };
  // ONE's own check, before the plan leaves the server (0317): what a lookup may press and type is decided here at the
  // deploy, whatever version the lawyer's extension is, and marked for its runner to refuse too.
  const { problems } = checkLookupPlan(plan, input.frames, facts);
  noteRefused(service, { orgId: lookup.org_id, subject: "filing_lookup", id: lookup.id, problems });
  return { ok: true, plan: markRefused(plan, problems) };
}

/** The runner keeps its claim while the lawyer acts on the court's screen. */
export async function touchLookup(service: SupabaseClient, lookupId: string, claim: number): Promise<boolean | null> {
  const { data, error } = await service.rpc("touch_filing_lookup", { target_lookup: lookupId, target_claim: claim });
  return error ? null : data === true;
}

/**
 * Records what came of a lookup (`record_filing_lookup`): found with the number the extension read beside the
 * claimant on the court's list, and that row kept as the receipt (a PDF of the firm); not found; unclear; or stopped
 * with why. A receipt that could not be kept never keeps the lookup from being recorded. The firm's clients are told
 * once the lawsuit is filed.
 */
export async function recordLookup(
  deps: LookupDeps,
  input: {
    orgId: string;
    lookupId: string;
    claim: number;
    systemKey: string;
    outcome: "found" | "not_found" | "unclear" | "stopped";
    number: string | null;
    day: string | null;
    text: string | null;
    error: string | null;
  },
): Promise<{ ok: true; code: string } | { ok: false; code: string }> {
  const { service } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const store = supabaseFileStore(service);

  let receipt: { id: string; path: string } | null = null;
  if (input.outcome === "found" && input.number && input.text) {
    try {
      const system = await systemOf(service, input.systemKey);
      const pdf = await renderTextPdf({
        blocks: lookupReceiptBlocks({
          system: system?.name ?? input.systemKey,
          number: input.number,
          day: input.day,
          at: now,
          text: input.text,
        }),
        title: "Recibo de protocolo",
        author: system?.name ?? "",
        producer: "ONE",
      });
      const reserved = await store.reserve({
        orgId: input.orgId,
        purpose: "filing_receipt",
        name: `recibo-protocolo-${input.number}.pdf`,
        mime: "application/pdf",
        bytes: pdf.byteLength,
      });
      if (reserved.ok) {
        await store.put(reserved.storagePath, pdf, "application/pdf");
        const kept = await store.confirm(reserved.fileId, await measureFile(pdf));
        if (kept.ok) receipt = { id: reserved.fileId, path: reserved.storagePath };
        else await takeBackFile(store, reserved.fileId, reserved.storagePath);
      }
    } catch {
      receipt = null;
    }
  }

  const { data, error } = await service.rpc("record_filing_lookup", {
    target_lookup: input.lookupId,
    target_claim: input.claim,
    target_outcome: input.outcome,
    target_case_number: input.outcome === "found" ? input.number : null,
    target_filed_on: input.outcome === "found" ? input.day : null,
    target_receipt_file: receipt?.id ?? null,
    target_error: input.error,
  });
  if (error) {
    if (receipt) await takeBackFile(store, receipt.id, receipt.path).catch(() => undefined);
    return { ok: false, code: "unavailable" };
  }
  const answer = (data ?? {}) as { ok?: boolean; code?: string };
  const code = String(answer.code ?? "failed");
  if (receipt && code !== "found") await takeBackFile(store, receipt.id, receipt.path).catch(() => undefined);
  if (!answer.ok) return { ok: false, code };
  // The client is told the lawsuit was filed, as when ONE files it.
  if (code === "found") await (deps.notify ?? settleFirmNotices)(input.orgId);
  return { ok: true, code };
}
