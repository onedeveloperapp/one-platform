import { describe, expect, it } from "vitest";

import {
  type Attendance,
  attendanceOf,
  candidateOutcomeOf,
  greetingText,
  type LawAreaInfo,
  listOf,
  notAttendedText,
  type OpenVacancy,
  ownAreaKey,
  personReason,
  referralReason,
  referralText,
  routeInput,
  routeOf,
  type RouteReading,
  routeReadingOf,
  routeStateOf,
  vacancyKey,
  vacancyReason,
  vacancyReceivedText,
  vacancyWhichText,
} from "@/lib/conversations/routing";
import { eventWords, type ThreadEvent, TOLD_WAYS } from "@/lib/whatsapp/conversations";

const LAW: LawAreaInfo[] = [
  { key: "passageiro", name: "Direito do Passageiro", covers: "voo cancelado" },
  { key: "familia", name: "Família e sucessões", covers: "divórcio" },
  { key: "trabalhista", name: "Trabalhista", covers: "demissão" },
];

const FAMILY = {
  id: "a1b2c3d4-0000-4000-8000-000000000001",
  lawArea: "familia",
  name: "Família e sucessões",
  scriptId: null,
};
const AGRO = {
  id: "e5f6a7b8-0000-4000-8000-000000000002",
  lawArea: null,
  name: "Direito do agronegócio",
  scriptId: null,
};

const firm = (over: Partial<Attendance> = {}): Attendance => ({
  attends: true,
  declared: true,
  areas: [{ id: "p", lawArea: "passageiro", name: "Direito do Passageiro", scriptId: null }, FAMILY, AGRO],
  modules: ["direito-do-passageiro"],
  ...over,
});

const read = (over: Partial<RouteReading>): RouteReading => ({
  subject: "area",
  area: null,
  vacancy: null,
  summary: null,
  sure: true,
  ...over,
});

const FRESH = { greeted: false, asked: null };

describe("routeOf", () => {
  it("lets a person answer while ONE does not attend for the firm, whatever was written", () => {
    expect(routeOf(read({ area: "passageiro" }), firm({ attends: false }), FRESH, LAW)).toEqual({ way: "closed" });
  });

  it("takes a subject of an area with its script published to the script's triage (0274)", () => {
    const scripted = { ...FAMILY, scriptId: "c2730000-0000-4000-8000-000000000001" };
    expect(routeOf(read({ area: "familia" }), firm({ areas: [scripted, AGRO] }), FRESH, LAW)).toEqual({
      way: "area",
      area: scripted,
    });
    // With no script published, ONE asks once what the person needs and a person continues, as before.
    expect(routeOf(read({ area: "familia" }), firm(), FRESH, LAW)).toMatchObject({ way: "ask", topic: "area" });
  });

  it("takes a problem with a flight to the passenger's intake only where the firm uses the module", () => {
    expect(routeOf(read({ area: "passageiro" }), firm(), FRESH, LAW)).toEqual({ way: "passenger" });
    const without = firm({ modules: [], areas: [FAMILY] });
    expect(routeOf(read({ area: "passageiro" }), without, FRESH, LAW)).toEqual({
      way: "decline",
      areaName: "Direito do Passageiro",
      areaKey: "passageiro",
      city: null,
    });
  });

  it("asks once what the person needs in an area of the firm, then a person continues", () => {
    expect(routeOf(read({ area: "familia" }), firm(), FRESH, LAW)).toEqual({
      way: "ask",
      topic: "area",
      area: FAMILY,
      key: "familia",
    });
    expect(routeOf(read({ area: "familia" }), firm(), { greeted: false, asked: "familia" }, LAW)).toEqual({
      way: "person",
      topic: "area",
      area: FAMILY,
      summary: null,
    });
    expect(routeOf(read({ area: "familia", summary: "quer se divorciar" }), firm(), FRESH, LAW)).toEqual({
      way: "person",
      topic: "area",
      area: FAMILY,
      summary: "quer se divorciar",
    });
  });

  it("knows the firm's own areas by their key", () => {
    const route = routeOf(read({ area: ownAreaKey(AGRO), summary: "contrato de arrendamento" }), firm(), FRESH, LAW);
    expect(route).toMatchObject({ way: "person", area: AGRO });
  });

  it("refuses an area ONE knows that the firm said it does not work in, and leaves it to a person before it said", () => {
    expect(routeOf(read({ area: "trabalhista" }), firm(), FRESH, LAW)).toEqual({
      way: "decline",
      areaName: "Trabalhista",
      areaKey: "trabalhista",
      city: null,
    });
    // The city the person said goes with the way: it tells the firm's colleagues of the area apart (0340).
    expect(routeOf(read({ area: "trabalhista", city: "Anápolis" }), firm(), FRESH, LAW)).toMatchObject({
      way: "decline",
      city: "Anápolis",
    });
    expect(routeOf(read({ area: "trabalhista" }), firm({ declared: false }), FRESH, LAW)).toMatchObject({
      way: "ask",
      topic: "outra",
    });
  });

  it("asks once about a lawsuit that already runs", () => {
    expect(routeOf(read({ subject: "processo" }), firm(), FRESH, LAW)).toMatchObject({ way: "ask", topic: "processo" });
    expect(routeOf(read({ subject: "processo" }), firm(), { greeted: false, asked: "processo" }, LAW)).toMatchObject({
      way: "person",
      topic: "processo",
    });
  });

  it("greets once, and a second greeting goes to a person", () => {
    expect(routeOf(read({ subject: "cumprimento" }), firm(), FRESH, LAW)).toEqual({ way: "greet" });
    expect(routeOf(read({ subject: "cumprimento" }), firm(), { greeted: true, asked: null }, LAW)).toMatchObject({
      way: "person",
      topic: "greeted",
    });
  });

  it("sets aside what is surely nothing of a client, and gives a person anything the model was unsure of", () => {
    expect(routeOf(read({ subject: "nao_juridico" }), firm(), FRESH, LAW)).toEqual({ way: "aside" });
    expect(routeOf(read({ subject: "nao_juridico", sure: false }), firm(), FRESH, LAW)).toMatchObject({
      way: "person",
      topic: "unsure",
    });
    expect(routeOf(read({ area: "trabalhista", sure: false }), firm(), FRESH, LAW)).toMatchObject({
      way: "person",
      topic: "unsure",
    });
    expect(routeOf(null, firm(), FRESH, LAW)).toMatchObject({ way: "person", topic: "unsure" });
  });
});

describe("the readings", () => {
  it("reads the task's answer, the area only for an area, and never a mark as the summary", () => {
    expect(
      routeReadingOf({ assunto: "area", area: " Familia ", resumo: "quer  se divorciar", certeza: "alta" }),
    ).toEqual({
      subject: "area",
      area: "familia",
      vacancy: null,
      summary: "quer se divorciar",
      sure: true,
      city: null,
    });
    expect(routeReadingOf({ assunto: "processo", area: "familia", resumo: "[nome 1]", certeza: "baixa" })).toEqual({
      subject: "processo",
      area: null,
      vacancy: null,
      summary: null,
      sure: false,
      city: null,
    });
    // The city the person said, only of an area, never a mark of a masked identifier nor digits (0340).
    expect(routeReadingOf({ assunto: "area", area: "familia", cidade: " Goiânia ", certeza: "alta" })?.city).toBe(
      "Goiânia",
    );
    expect(routeReadingOf({ assunto: "area", area: "familia", cidade: "[nome 1]", certeza: "alta" })?.city).toBeNull();
    expect(routeReadingOf({ assunto: "area", area: "familia", cidade: "74000-000", certeza: "alta" })?.city).toBeNull();
    expect(routeReadingOf({ assunto: "processo", cidade: "Goiânia", certeza: "alta" })?.city).toBeNull();
    expect(routeReadingOf({ assunto: "outro" })).toBeNull();
    expect(routeReadingOf(null)).toBeNull();
  });

  it("reads the firm's attendance and the routing's state", () => {
    expect(
      attendanceOf({
        ok: true,
        attends: true,
        declared: false,
        areas: [
          { id: "x", law_area: null, name: "Agro", script_id: "s1" },
          { id: "", name: "sem id" },
        ],
        modules: ["direito-do-passageiro", 3],
      }),
    ).toEqual({
      attends: true,
      declared: false,
      areas: [{ id: "x", lawArea: null, name: "Agro", scriptId: "s1" }],
      modules: ["direito-do-passageiro"],
    });
    expect(attendanceOf({ ok: false })).toBeNull();
    expect(routeStateOf({ greeted: true, asked: "familia" })).toEqual({
      greeted: true,
      asked: "familia",
      vacancy: null,
      presented: true,
    });
    expect(routeStateOf(null)).toEqual({ greeted: false, asked: null, vacancy: null, presented: false });
    expect(routeStateOf({ asked: "vaga", vacancy: "v1", presented: true })).toEqual({
      greeted: false,
      asked: "vaga",
      vacancy: "v1",
      presented: true,
    });
  });

  it("hands the model the areas ONE knows and the firm's own, and the messages masked", () => {
    const input = routeInput(
      { firm: "Souza Advogados", messages: [{ author: "cliente", kind: "text", text: "oi", at: "" }] },
      firm(),
      LAW,
    );
    const areas = input.areas_do_direito as { chave: string }[];
    expect(areas.map((area) => area.chave)).toEqual(["passageiro", "familia", "trabalhista", ownAreaKey(AGRO)]);
    expect(input.mensagens).toEqual([{ quem: "cliente", tipo: "text", texto: "oi" }]);
  });
});

describe("what ONE writes", () => {
  it("greets with the firm's areas, and refuses without pointing anywhere", () => {
    expect(listOf(["A", "B", "C"])).toBe("A, B e C");
    expect(greetingText("Souza", ["Família e sucessões", "Trabalhista"])).toBe(
      "Oi, aqui é o assistente virtual do escritório Souza. O escritório cuida de Família e sucessões e Trabalhista. Me conta em poucas palavras como posso ajudar.",
    );
    expect(greetingText("", [])).toBe(
      "Oi, aqui é o assistente virtual do escritório. Me conta em poucas palavras como posso ajudar.",
    );
    expect(notAttendedText("Trabalhista")).not.toMatch(/outro escritório|indic/i);
  });

  it("says the attendant's name when the firm gave one, always as the firm's virtual assistant (0340)", () => {
    expect(greetingText("Souza", ["Família"], "Clara")).toBe(
      "Oi, aqui é Clara, assistente virtual do escritório Souza. O escritório cuida de Família. Me conta em poucas palavras como posso ajudar.",
    );
    expect(greetingText("Souza", [], "  ")).toBe(
      "Oi, aqui é o assistente virtual do escritório Souza. Me conta em poucas palavras como posso ajudar.",
    );
  });

  it("passes only the colleague's contact, and tells the team whose (0340)", () => {
    const colleague = { name: "Renata Lins", oab: "OAB/GO 99.101", city: "Goiânia", contact: "(62) 90000-0190" };
    expect(referralText("Família", colleague)).toBe(
      "Obrigado por escrever. O escritório não atende casos de Família, mas indica quem atende: Renata Lins, OAB/GO 99.101, em Goiânia. O contato é (62) 90000-0190.",
    );
    expect(referralReason("Família", "Renata Lins")).toBe(
      "Área que o escritório não atende (Família): o ONE passou o contato de Renata Lins, colega que atende a área.",
    );
  });

  it("tells the team the way, the area and what the person needs", () => {
    expect(personReason({ way: "person", topic: "area", area: FAMILY, summary: "quer se divorciar" })).toBe(
      "Contato novo de Família e sucessões. O que a pessoa precisa: quer se divorciar",
    );
    expect(personReason({ way: "closed" })).toMatch(/setup/);
  });

  it("writes no dash and no exclamation mark", () => {
    const words = [
      greetingText("Souza", ["Família"]),
      notAttendedText("Trabalhista"),
      personReason({ way: "aside" }),
      personReason({ way: "decline", areaName: "Trabalhista", areaKey: "trabalhista", city: null }),
      greetingText("Souza", ["Família"], "Clara"),
      referralText("Família", { name: "Renata Lins", oab: "OAB/GO 99.101", city: "Goiânia", contact: "x@y.br" }),
      referralReason("Família", "Renata Lins"),
    ].join(" ");
    expect(words).not.toMatch(/[—–!]/);
  });
});

describe("the thread's words of a new contact's way", () => {
  const event = (kind: string, way: string | null, reason: string | null): ThreadEvent => ({
    id: "e",
    kind,
    at: "",
    momentLabel: "",
    caseId: null,
    seq: null,
    reason,
    actorName: null,
    fromPhone: false,
    paper: null,
    way,
  });

  it("tells each way the thread shows, and the conversation set aside with its reason", () => {
    expect(eventWords(event("routed", "greet", null)).key).toBe("inbox-event-routed-greet");
    expect(eventWords(event("routed", "ask", "Família e sucessões"))).toEqual({
      key: "inbox-event-routed-ask-area",
      values: { area: "Família e sucessões" },
    });
    expect(eventWords(event("routed", "decline", "Trabalhista")).values).toEqual({ area: "Trabalhista" });
    expect(eventWords(event("routed", "closed", null)).key).toBe("inbox-event-routed-closed");
    expect(eventWords(event("routed", "referred", "Família"))).toEqual({
      key: "inbox-event-routed-referred",
      values: { area: "Família" },
    });
    expect(eventWords(event("set_aside", null, "Propaganda")).values).toEqual({ reason: "Propaganda" });
    // A person called and a conversation set aside are told by their own events.
    expect(TOLD_WAYS).not.toContain("person");
    expect(TOLD_WAYS).not.toContain("aside");
  });
});

describe("who wants an open vacancy (0334)", () => {
  const LAWYER: OpenVacancy = { id: "0a1b2c3d-0000-4000-8000-000000000001", title: "Advogado trabalhista" };
  const INTERN: OpenVacancy = { id: "4e5f6a7b-0000-4000-8000-000000000002", title: "Estagiário" };
  const job = (over: Partial<RouteReading> = {}) => read({ subject: "vaga", ...over });

  it("takes the vacancy the person named, or the only one open, to its selection", () => {
    expect(routeOf(job({ vacancy: vacancyKey(INTERN) }), firm(), FRESH, LAW, [LAWYER, INTERN])).toEqual({
      way: "vacancy",
      vacancy: INTERN,
    });
    expect(routeOf(job(), firm(), FRESH, LAW, [LAWYER])).toEqual({ way: "vacancy", vacancy: LAWYER });
    // A key that is no open vacancy is never taken as one.
    expect(routeOf(job({ vacancy: "vaga-ffffffff" }), firm(), FRESH, LAW, [LAWYER])).toEqual({
      way: "vacancy",
      vacancy: LAWYER,
    });
  });

  it("asks once which among several, and leaves it to the team after", () => {
    expect(routeOf(job(), firm(), FRESH, LAW, [LAWYER, INTERN])).toEqual({
      way: "vacancy_ask",
      vacancies: [LAWYER, INTERN],
    });
    expect(routeOf(job(), firm(), { greeted: false, asked: "vaga" }, LAW, [LAWYER, INTERN])).toEqual({
      way: "vacancy_unsure",
    });
  });

  it("reads a wish to work with no vacancy open as nothing of a client, and a doubt as a person's", () => {
    expect(routeOf(job(), firm(), FRESH, LAW, [])).toEqual({ way: "aside" });
    expect(routeOf(job({ sure: false }), firm(), FRESH, LAW, [LAWYER])).toMatchObject({
      way: "person",
      topic: "unsure",
    });
    expect(routeOf(job(), firm({ attends: false }), FRESH, LAW, [LAWYER])).toEqual({ way: "closed" });
  });

  it("reads the vacancy's key, and never keeps a candidate's words as a summary", () => {
    expect(
      routeReadingOf({ assunto: "vaga", area: "x", vaga: " VAGA-0A1B2C3D ", resumo: "sou advogada", certeza: "alta" }),
    ).toEqual({ subject: "vaga", area: null, vacancy: "vaga-0a1b2c3d", summary: null, sure: true, city: null });
    expect(
      routeReadingOf({ assunto: "area", area: "familia", vaga: "vaga-0a1b2c3d", resumo: "", certeza: "alta" }),
    ).toMatchObject({ vacancy: null });
    expect(vacancyKey(LAWYER)).toBe("vaga-0a1b2c3d");
  });

  it("hands the model the open vacancies by key and title only", () => {
    const input = routeInput({ firm: "Souza", messages: [] }, firm(), LAW, [LAWYER]);
    expect(input.vagas_abertas).toEqual([{ chave: "vaga-0a1b2c3d", titulo: "Advogado trabalhista" }]);
    expect(routeInput({ firm: "Souza", messages: [] }, firm(), LAW).vagas_abertas).toEqual([]);
  });

  it("reads what the selection answered, a bad phone apart from a bad name", () => {
    expect(candidateOutcomeOf({ ok: true, code: "added", id: "c" })).toBe("added");
    expect(candidateOutcomeOf({ ok: false, code: "already_applied" })).toBe("already");
    expect(candidateOutcomeOf({ ok: false, code: "vacancy_not_open" })).toBe("closed");
    expect(candidateOutcomeOf({ ok: false, code: "invalid_data", field: "name" })).toBe("bad_name");
    expect(candidateOutcomeOf({ ok: false, code: "invalid_data", field: "phone" })).toBe("bad_phone");
    expect(candidateOutcomeOf(null)).toBe("failed");
  });

  it("writes the firm's default words and the team's reason with no dash and no exclamation mark", () => {
    expect(vacancyWhichText(["Advogado trabalhista", "Estagiário"])).toContain("Advogado trabalhista e Estagiário");
    expect(vacancyReason("added", "Estagiário")).toContain("seleção da vaga Estagiário");
    const words = [
      vacancyReceivedText("Estagiário"),
      vacancyWhichText(["A", "B"]),
      ...(["added", "already", "closed", "bad_name", "bad_phone", "failed", "unsure"] as const).map((outcome) =>
        vacancyReason(outcome, "Estagiário"),
      ),
      vacancyReason("failed", null),
    ].join(" ");
    expect(words).not.toMatch(/[—–!]/);
  });
});
