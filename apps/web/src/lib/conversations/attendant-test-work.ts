import "server-only";

import { runFirmTask } from "@/lib/ai/executor";
import { areaOpening } from "@/lib/areas/area-intake";
import { firstNameOf } from "@/lib/cases/cases";
import {
  calledMessage,
  cleanReply,
  CONVERSATION_TASK,
  courseForModel,
  modelAnswerOf,
  type TurnMessage,
} from "@/lib/conversations/agent";
import { approvedPersonality, lawAreasOf, openVacanciesOf } from "@/lib/conversations/agent-work";
import { assistantWho, presented } from "@/lib/conversations/attendant";
import {
  clientNote,
  routeNote,
  stateAfter,
  type TestAnswer,
  type TestLine,
  type TestState,
} from "@/lib/conversations/attendant-test";
import { colleagueForReferral } from "@/lib/conversations/colleagues";
import { intakeOpening } from "@/lib/conversations/intake";
import {
  askSummaryText,
  attendanceOf,
  greetingText,
  listOf,
  notAttendedText,
  referralText,
  type ReferredColleague,
  ROUTE_TASK,
  routeInput,
  routeOf,
  routeReadingOf,
  vacancyReceivedText,
  vacancyWhichText,
} from "@/lib/conversations/routing";
import { fillMessage } from "@/lib/firm/messages";
import { firmMessageText } from "@/lib/firm/messages-read";
import { profileForModel } from "@/lib/firm/personality";
import { checkMessage } from "@flyee/whatsapp/rules";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The test phone's work (migration 0344): the same reading of the subject, the same way and the same words a real
 * conversation would take, by the firm's AI, with nothing written but the AI's own record (`attendant_test`, whose
 * answers never wait in the approvals' queue). Nothing is sent, no case is opened, no referral is recorded.
 */

/** The subject every run of the phone is recorded under: the firm, as a test of its attendant. */
const testSubject = (orgId: string) => ({ type: "attendant_test", id: orgId });

const messagesOf = (lines: readonly TestLine[]): TurnMessage[] =>
  lines.map((line) => ({ author: line.from === "person" ? "cliente" : "one", kind: "text", text: line.text, at: "" }));

async function words(
  service: SupabaseClient,
  orgId: string,
  key: string,
  fallback: string,
  values: Record<string, string> = {},
): Promise<string> {
  const firm = await firmMessageText(service, orgId, key).catch(() => null);
  return firm ? fillMessage(firm, values) : fallback;
}

/** What the attendant would answer somebody new, after the person's last line. Null when the firm could not be read. */
export async function simulateNewContact(
  service: SupabaseClient,
  input: {
    orgId: string;
    firm: string;
    attendant: string | null;
    requestedBy: string;
    lines: readonly TestLine[];
    state: TestState;
  },
): Promise<TestAnswer | null> {
  const { orgId, firm: firmName, attendant, state } = input;
  if (state.team) return { reply: null, note: { key: "attendant-test-read-team", values: {} }, state };
  if (state.triage) return { reply: null, note: { key: "attendant-test-read-triage", values: {} }, state };

  const { data, error } = await service.rpc("firm_attendance", { target_org: orgId });
  const firm = error ? null : attendanceOf(data);
  if (!firm) return null;
  const [areas, vacancies] = await Promise.all([lawAreasOf(service), openVacanciesOf(service, orgId)]);
  let route = routeOf(null, firm, state, areas, vacancies);
  if (firm.attends) {
    const run = await runFirmTask({
      orgId,
      task: ROUTE_TASK,
      input: routeInput({ firm: firmName, messages: messagesOf(input.lines) }, firm, areas, vacancies),
      requestedBy: input.requestedBy,
      subject: testSubject(orgId),
    }).catch(() => null);
    if (!run || run.kind !== "finished") return null;
    route = routeOf(routeReadingOf(run.output), firm, state, areas, vacancies);
  }

  const who = assistantWho(firmName, attendant);
  const tell = (body: string) => (state.presented ? body : presented(body, firmName, attendant));
  let reply: string | null = null;
  let colleague: ReferredColleague | null = null;
  switch (route.way) {
    case "greet": {
      const names = firm.areas.map((area) => area.name);
      reply = await words(service, orgId, "greeting", greetingText(firmName, names, attendant), {
        escritorio: firmName,
        areas: listOf(names),
        atendente: who,
      });
      break;
    }
    case "ask":
      reply = tell(
        await words(service, orgId, "ask_summary", askSummaryText(), { area: route.area?.name ?? "", atendente: who }),
      );
      break;
    case "person":
      reply = tell(await words(service, orgId, "called_person", calledMessage));
      break;
    case "decline": {
      const referral = await colleagueForReferral(service, orgId, route.areaKey, {
        city: route.city,
        whatsapp: null,
      }).catch(() => null);
      colleague = referral?.said ?? null;
      reply = tell(
        colleague
          ? await words(service, orgId, "colleague_referral", referralText(route.areaName, colleague), {
              area: route.areaName,
              colega: colleague.name,
              oab: colleague.oab,
              cidade: colleague.city,
              contato: colleague.contact,
              escritorio: firmName,
              atendente: who,
            })
          : await words(service, orgId, "not_attended", notAttendedText(route.areaName), {
              area: route.areaName,
              escritorio: firmName,
              atendente: who,
            }),
      );
      break;
    }
    case "vacancy":
      reply = tell(
        await words(service, orgId, "vacancy_received", vacancyReceivedText(route.vacancy.title), {
          vaga: route.vacancy.title,
          escritorio: firmName,
          atendente: who,
        }),
      );
      break;
    case "vacancy_ask": {
      const titles = route.vacancies.map((vacancy) => vacancy.title);
      reply = tell(
        await words(service, orgId, "vacancy_which", vacancyWhichText(titles), {
          vagas: listOf(titles),
          escritorio: firmName,
          atendente: who,
        }),
      );
      break;
    }
    case "passenger":
      reply = intakeOpening(firmName, state.presented, attendant);
      break;
    case "area":
      reply = state.presented ? null : areaOpening(firmName, attendant);
      break;
    default:
      reply = null;
  }
  return { reply, note: routeNote(route, colleague), state: stateAfter(route, state) };
}

/** What a case's client was told on their link, as `attendant_test_case` (0344) reads it. */
export type TestCase = { seq: number; status: string; client: string; facts: Record<string, unknown> };

export function testCaseOf(raw: unknown): TestCase | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const seq = Number(row.numero);
  const facts = row.o_que_o_link_mostra;
  if (!Number.isInteger(seq) || !facts || typeof facts !== "object" || Array.isArray(facts)) return null;
  return {
    seq,
    status: typeof row.etapa === "string" ? row.etapa : "",
    client: typeof row.cliente === "string" ? row.cliente : "",
    // As the conversation reads it: a movement the case's lawyer explains is said only as such (0343).
    facts: courseForModel(facts as Record<string, unknown>),
  };
}

/** What the attendant would answer a client of one of the firm's cases. Null when the AI did not answer. */
export async function simulateClient(
  service: SupabaseClient,
  input: {
    orgId: string;
    firm: string;
    attendant: string | null;
    requestedBy: string;
    lines: readonly TestLine[];
    testCase: TestCase;
  },
): Promise<TestAnswer | null> {
  const { orgId, testCase } = input;
  const personality = await approvedPersonality(service, orgId).catch(() => null);
  const run = await runFirmTask({
    orgId,
    task: CONVERSATION_TASK,
    input: {
      escritorio: input.firm,
      ...(input.attendant ? { atendente: input.attendant } : {}),
      passageiro: firstNameOf(testCase.client) || null,
      aviso: null,
      casos: [
        {
          numero: testCase.seq,
          etapa: testCase.status,
          link_enviado: true,
          cliente_terminou_o_link: false,
          o_que_o_link_mostra: testCase.facts,
        },
      ],
      mensagens: messagesOf(input.lines).map((message) => ({
        quem: message.author,
        tipo: message.kind,
        texto: message.text,
      })),
      ...(personality ? { perfil: profileForModel(personality.profile) } : {}),
    },
    requestedBy: input.requestedBy,
    subject: testSubject(orgId),
  }).catch(() => null);
  if (!run || run.kind !== "finished") return null;
  const answer = modelAnswerOf(run.output);
  const lawyerOfCase =
    typeof testCase.facts.advogado === "string" && testCase.facts.advogado ? testCase.facts.advogado : null;
  if (answer && answer.meeting !== "nao")
    // The times are the lawyer's, read from the Agenda: the test phone sends nothing and books nothing, so it says
    // what ONE would do.
    return {
      reply: null,
      note: clientNote({
        seq: testCase.seq,
        answered: false,
        called: false,
        lawyer: lawyerOfCase,
        flagged: false,
        meeting: answer.meeting,
      }),
      state: { greeted: false, asked: null, presented: true, team: false, triage: false },
    };
  const drafted = cleanReply(answer?.reply);
  // What the bar's rules weigh (a promise, a price, pressure) never goes as ONE's word: a person would answer.
  const flagged = drafted ? checkMessage(drafted).length > 0 : false;
  const called = flagged || !answer || Boolean(answer.callPerson) || answer.intent === "parar";
  const reply =
    drafted && !flagged ? drafted : called ? await words(service, orgId, "called_person", calledMessage) : null;
  const lawyer = lawyerOfCase;
  return {
    reply,
    note: clientNote({
      seq: testCase.seq,
      answered: Boolean(drafted) && !flagged,
      called,
      lawyer,
      flagged,
      held: Boolean(run.approvalId),
    }),
    state: { greeted: false, asked: null, presented: true, team: false, triage: false },
  };
}
