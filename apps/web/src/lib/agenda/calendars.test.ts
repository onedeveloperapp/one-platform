import { readAgendaItems } from "./agenda";
import type { CalendarItem } from "./calendars";
import {
  agendaBands,
  agendaPlaceAddress,
  bandsOn,
  calendarItems,
  courtDayTouches,
  hourShare,
  hoursOf,
  itemCase,
  itemLanes,
  itemMinutes,
  modeOf,
  publicationAsks,
  readCalendarsOff,
  readDay,
  readPeopleOff,
  visibleItems,
} from "./calendars";
import { describe, expect, it } from "vitest";

// Every person, case and number here is invented.
const ANA = "a3330000-0000-4000-8000-000000000001";
const BRUNO = "a3330000-0000-4000-8000-000000000002";

const raw = {
  deadlines: [
    {
      id: "d1",
      act: "contestacao",
      act_name: "Contestação",
      title: "Contestação",
      status: "confirmed",
      due_on: "2099-03-01",
      case_id: "c31",
      case_seq: 31,
      cnj: "1000301-27.2099.8.09.0100",
      court: "TJGO",
      people: [ANA],
    },
    {
      id: "d2",
      act: "replica",
      act_name: "Réplica",
      title: "Réplica",
      status: "proposed",
      due_on: "2099-03-04",
      case_id: "c22",
      case_seq: 22,
      cnj: "1000302-12.2099.8.09.0100",
      court: "TJGO",
      people: [BRUNO],
    },
  ],
  hearings: [
    {
      id: "h1",
      kind: "conciliacao",
      mode: "videoconferencia",
      status: "scheduled",
      starts_at: "2099-03-03T17:00:00Z",
      time_zone: "America/Sao_Paulo",
      case_id: "c27",
      case_seq: 27,
      cnj: "1000303-94.2099.8.09.0100",
      court: "TJGO",
      attendee_user_id: ANA,
      people: [ANA],
    },
  ],
  sessions: [],
  tasks: [
    {
      id: "t1",
      title: "Separar as provas",
      starts_on: "2099-03-03",
      done: false,
      case_id: "c15",
      case_seq: 15,
      is_test: false,
      people: [BRUNO],
    },
    { id: "t2", title: "", starts_on: "2099-03-03", people: [] },
  ],
  publications: [
    {
      id: "p1",
      available_on: "2099-03-03",
      court: "TJGO",
      cnj: "10003012720998090100",
      kind: "Intimação",
      document_type: "Sentença",
      category: "decisao",
      ack_owed: true,
      case_id: "c8",
      case_seq: 8,
      is_test: false,
    },
    { id: "p2", available_on: "2099-03-02", court: "TJGO", cnj: "1", kind: "Intimação", category: null },
    { id: "p3", available_on: "nope", court: "TJGO" },
  ],
  court_days: [
    {
      court: "TJGO",
      day: "2099-03-10",
      kind: "closed",
      label: "Dia sem expediente",
      proceeding_kinds: [],
      systems: [],
      comarcas: [],
    },
    {
      court: "TJGO",
      day: "2099-03-11",
      kind: "closed",
      label: "Dia sem expediente",
      proceeding_kinds: [],
      systems: [],
      comarcas: [],
    },
    {
      court: "TJSP",
      day: "2099-03-10",
      kind: "closed",
      label: "Dia sem expediente",
      proceeding_kinds: [],
      systems: [],
      comarcas: [],
    },
    {
      court: "TJGO",
      day: "2099-03-13",
      kind: "closed",
      label: "Aniversário de Anápolis",
      proceeding_kinds: [],
      systems: [],
      comarcas: ["Anápolis"],
    },
    {
      court: "TJGO",
      day: "2099-03-16",
      kind: "suspended",
      label: "Só no juizado",
      proceeding_kinds: ["juizado"],
      systems: [],
      comarcas: [],
    },
    {
      court: "TJGO",
      day: "2099-04-21",
      kind: "closed",
      label: "Tiradentes no tribunal",
      proceeding_kinds: [],
      systems: [],
      comarcas: [],
    },
    { court: "TJGO", day: "2099-03-17", kind: "partial", label: "Meio expediente" },
  ],
  court_places: [
    { court: "TJGO", kind: "comum", system: "pje", comarca: "Comarca de Anápolis" },
    { court: "TJSP", kind: "comum", system: "esaj", comarca: "São Paulo" },
  ],
  duration_minutes: 60,
};

const items = readAgendaItems(raw, 0);

describe("the calendars the agenda reads (0333)", () => {
  it("reads the tasks, the publications and the courts' days, leaving out what is not whole", () => {
    expect(items.tasks?.map((task) => task.id)).toEqual(["t1"]);
    expect(items.publications?.map((publication) => publication.id)).toEqual(["p1", "p2"]);
    expect(items.publications?.[0]).toMatchObject({ category: "decisao", ackOwed: true, documentType: "Sentença" });
    expect(items.publications?.[1]).toMatchObject({ category: null, ackOwed: false, caseId: null });
    expect(items.courtDays?.map((day) => day.day)).toEqual([
      "2099-03-10",
      "2099-03-11",
      "2099-03-10",
      "2099-03-13",
      "2099-03-16",
      "2099-04-21",
    ]);
    expect(items.courtPlaces).toHaveLength(2);
  });

  it("says what a publication asks: its triage, the awareness of ONE's, a deadline, a hearing, or nothing", () => {
    expect(publicationAsks({ category: null, ackOwed: false })).toBe("triage");
    expect(publicationAsks({ category: "decisao", ackOwed: true })).toBe("ack");
    expect(publicationAsks({ category: "prazo", ackOwed: false })).toBe("deadline");
    expect(publicationAsks({ category: "audiencia", ackOwed: false })).toBe("hearing");
    expect(publicationAsks({ category: "outro", ackOwed: false })).toBe("none");
  });
});

describe("each item in its calendar", () => {
  const all = calendarItems(items, "2099-03-01", "2099-03-31", "2099-03-03");

  it("puts each item on its day, the fatal deadline first, then what has an hour, the publications and the tasks", () => {
    expect(all.filter((item) => item.day === "2099-03-03").map((item) => [item.calendar, item.time])).toEqual([
      ["audiencias", "14:00"],
      ["publicacoes", null],
      ["tarefas", null],
    ]);
    expect(all.map((item) => item.calendar)).toEqual([
      "prazos",
      "publicacoes",
      "audiencias",
      "publicacoes",
      "tarefas",
      "prazos",
    ]);
  });

  it("marks a fatal deadline past its day as overdue, never one to come", () => {
    expect(all.find((item) => item.id === "fatal:d1")?.overdue).toBe(true);
    expect(all.find((item) => item.id === "fatal:d2")?.overdue).toBe(false);
  });

  it("keeps a deadline and a publication the whole firm's, a hearing and a task of their people", () => {
    expect(all.find((item) => item.id === "fatal:d2")?.people).toEqual([]);
    expect(all.find((item) => item.id === "hearing:h1")?.people).toEqual([ANA]);
    expect(all.find((item) => item.id === "task:t1")?.people).toEqual([BRUNO]);
    expect(itemCase(all.find((item) => item.id === "publication:p1")!)).toEqual({
      caseId: "c8",
      caseSeq: 8,
      isTest: false,
    });
  });

  it("hides a calendar switched off, and a person's items when every person of them is off", () => {
    const noPublications = visibleItems(all, new Set(["publicacoes"]), new Set());
    expect(noPublications.some((item) => item.calendar === "publicacoes")).toBe(false);
    const noAna = visibleItems(all, new Set(), new Set([ANA]));
    expect(noAna.some((item) => item.id === "hearing:h1")).toBe(false);
    // Ana's deadline stays: a deadline is the whole firm's.
    expect(noAna.some((item) => item.id === "fatal:d1")).toBe(true);
    expect(noAna.some((item) => item.id === "task:t1")).toBe(true);
  });
});

describe("the meetings with a lawyer (0352)", () => {
  const withMeetings = readAgendaItems(
    {
      ...raw,
      meetings: [
        {
          id: "m1",
          status: "scheduled",
          outcome: null,
          starts_at: "2099-03-03T13:00:00Z",
          ends_at: "2099-03-03T13:30:00Z",
          mode: "office",
          time_zone: "America/Sao_Paulo",
          contact: "Lúcia Andrade",
          blocks: true,
          by_one: true,
          conversation_id: "w1",
          case_id: "c27",
          case_seq: 27,
          is_test: false,
          people: [BRUNO],
        },
        {
          id: "m2",
          status: "done",
          outcome: "seguir",
          starts_at: "2099-03-04T22:30:00Z",
          ends_at: "2099-03-04T23:30:00Z",
          mode: "video",
          contact: "",
          blocks: false,
          by_one: false,
          conversation_id: "w2",
          case_id: null,
          case_seq: null,
          people: [],
        },
        { id: "m3", status: "cancelled", starts_at: "2099-03-05T13:00:00Z", ends_at: "2099-03-05T13:30:00Z" },
        { id: "m4", status: "scheduled", starts_at: null },
      ],
    },
    0,
  );
  const all = calendarItems(withMeetings, "2099-03-01", "2099-03-31", "2099-03-03");

  it("reads a meeting set or held, never one cancelled nor one with no time", () => {
    expect(withMeetings.meetings?.map((meeting) => meeting.id)).toEqual(["m1", "m2"]);
    expect(withMeetings.meetings?.[0]).toMatchObject({
      mode: "office",
      contact: "Lúcia Andrade",
      blocks: true,
      byOne: true,
      caseId: "c27",
      caseSeq: 27,
      people: [BRUNO],
    });
    expect(withMeetings.meetings?.[1]).toMatchObject({ outcome: "seguir", timeZone: "America/Sao_Paulo", people: [] });
  });

  it("puts a meeting at its hour in Brasília, in its own calendar, by the lawyer's hour beside the hearings", () => {
    expect(all.filter((item) => item.day === "2099-03-03").map((item) => [item.calendar, item.time])).toEqual([
      ["reunioes", "10:00"],
      ["audiencias", "14:00"],
      ["publicacoes", null],
      ["tarefas", null],
    ]);
    const held = all.find((item) => item.id === "meeting:m2");
    expect(held).toMatchObject({ day: "2099-03-04", time: "19:30", people: [] });
    expect(held?.source).toMatchObject({ kind: "meeting", endTime: "20:30" });
    expect(itemCase(all.find((item) => item.id === "meeting:m1")!)).toEqual({
      caseId: "c27",
      caseSeq: 27,
      isTest: false,
    });
  });

  it("is its lawyer's: switched off with the calendar, or with the lawyer", () => {
    expect(visibleItems(all, new Set(["reunioes"]), new Set()).some((item) => item.calendar === "reunioes")).toBe(
      false,
    );
    const noBruno = visibleItems(all, new Set(), new Set([BRUNO]));
    expect(noBruno.some((item) => item.id === "meeting:m1")).toBe(false);
    // A meeting whose lawyer left the firm has no person, and stays.
    expect(noBruno.some((item) => item.id === "meeting:m2")).toBe(true);
  });

  it("widens the week's hours to the hour a meeting ends in", () => {
    expect(hoursOf(all.filter((item) => item.day === "2099-03-04"))).toEqual({ first: 7, last: 21 });
  });

  it("stands a block as long as it lasts, beside only what it meets", () => {
    const day = all.filter((item) => item.day === "2099-03-03" && item.time !== null);
    const meeting = day.find((item) => item.id === "meeting:m1")!;
    const hearing = day.find((item) => item.calendar === "audiencias")!;
    expect(itemMinutes(meeting, 60)).toBe(30);
    expect(itemMinutes(hearing, 45)).toBe(45);
    // Nothing meets at 10:00 nor at 14:00: each takes the whole day.
    expect(Object.fromEntries(itemLanes(day, 60))).toEqual({
      "meeting:m1": { lane: 0, lanes: 1 },
      [hearing.id]: { lane: 0, lanes: 1 },
    });
    // A meeting at 14:30 meets the hearing: those two halve the day, the meeting at 10:00 keeps it whole.
    const source = meeting.source;
    if (source.kind !== "meeting") throw new Error("not a meeting");
    const later: CalendarItem = {
      ...meeting,
      id: "meeting:later",
      time: "14:30",
      source: { ...source, endTime: "15:00" },
    };
    expect(Object.fromEntries(itemLanes([...day, later], 60))).toEqual({
      "meeting:m1": { lane: 0, lanes: 1 },
      [hearing.id]: { lane: 0, lanes: 2 },
      "meeting:later": { lane: 1, lanes: 2 },
    });
  });

  it("keeps the calendar switched off in the address, in the calendars' order", () => {
    expect(readCalendarsOff("tarefas,reunioes")).toEqual(["tarefas", "reunioes"]);
    expect(
      agendaPlaceAddress(
        { mode: "dia", day: "2099-03-04", calendarsOff: ["tarefas", "reunioes"], peopleOff: [], module: null },
        "2099-03-03",
      ),
    ).toBe("/agenda?modo=dia&dia=2099-03-04&desligar=reunioes%2Ctarefas");
  });
});

describe("the days with no deadline", () => {
  it("keeps a court's day only where it touches a lawsuit of the firm", () => {
    const places = items.courtPlaces ?? [];
    const [first, , , anapolis, juizado] = items.courtDays ?? [];
    expect(courtDayTouches(first!, places)).toBe(true);
    // The comarca is compared as a comarca, "Comarca de Anápolis" and "Anápolis" alike.
    expect(courtDayTouches(anapolis!, places)).toBe(true);
    expect(courtDayTouches(juizado!, places)).toBe(false);
    expect(courtDayTouches(anapolis!, [{ court: "TJGO", kind: "comum", system: "pje", comarca: null }])).toBe(false);
  });

  it("merges days in a row, says a day of several courts once, and lets the national holiday say its own day", () => {
    const bands = agendaBands(items, "2099-03-01", "2099-04-30");
    expect(bands.map((band) => [band.kind, band.from, band.to, band.label, band.courts])).toEqual([
      ["closed", "2099-03-10", "2099-03-10", "Dia sem expediente", ["TJGO", "TJSP"]],
      ["closed", "2099-03-11", "2099-03-11", "Dia sem expediente", ["TJGO"]],
      ["closed", "2099-03-13", "2099-03-13", "Aniversário de Anápolis", ["TJGO"]],
      ["holiday", "2099-04-21", "2099-04-21", "Tiradentes", []],
    ]);
  });

  it("draws the suspension of the code from 20 December to 20 January, saying its end past the days drawn", () => {
    const bands = agendaBands({ ...items, courtDays: [] }, "2026-11-30", "2027-01-10");
    const suspension = bands.find((band) => band.kind === "suspension");
    expect(suspension).toMatchObject({ from: "2026-12-20", to: "2027-01-10", until: "2027-01-20" });
    expect(
      bandsOn(bands, "2026-12-25")
        .map((band) => band.kind)
        .sort(),
    ).toEqual(["holiday", "suspension"]);
    expect(bandsOn(bands, "2026-12-03")).toEqual([]);
  });
});

describe("the hours of a week", () => {
  it("draws 7 to 20 o'clock, widened to what has an hour", () => {
    expect(hoursOf([])).toEqual({ first: 7, last: 20 });
    const early = calendarItems(items, "2099-03-01", "2099-03-31", "2099-03-03").map((item) =>
      item.time ? { ...item, time: "06:30" } : item,
    );
    expect(hoursOf(early)).toEqual({ first: 6, last: 20 });
    expect(hourShare("13:30", 7, 20)).toBeCloseTo(6.5 / 13);
    expect(hourShare("23:00", 7, 20)).toBe(1);
  });
});

describe("the address of the Agenda", () => {
  it("opens on the list of hearings unless a way is asked", () => {
    expect(modeOf(undefined)).toBe("lista");
    expect(modeOf("mes")).toBe("mes");
    expect(modeOf("semana")).toBe("semana");
    expect(modeOf("ano")).toBe("lista");
  });

  it("reads a day only when it is one", () => {
    expect(readDay("2099-03-03")).toBe("2099-03-03");
    expect(readDay("2099-02-30")).toBeNull();
    expect(readDay("2099-3-3")).toBeNull();
    expect(readDay(null)).toBeNull();
  });

  it("keeps the way, the day, the calendars and the people switched off", () => {
    expect(
      agendaPlaceAddress(
        {
          mode: "mes",
          day: "2099-03-03",
          calendarsOff: ["tarefas", "publicacoes"],
          peopleOff: [BRUNO, ANA],
          module: null,
        },
        "2099-03-03",
      ),
    ).toBe(`/agenda?modo=mes&desligar=publicacoes%2Ctarefas&sem=${ANA}%2C${BRUNO}`);
    expect(
      agendaPlaceAddress(
        { mode: "lista", day: "2099-03-05", calendarsOff: ["prazos"], peopleOff: [], module: "m" },
        "2099-03-03",
      ),
    ).toBe("/agenda?modulo=m");
    expect(
      agendaPlaceAddress(
        { mode: "semana", day: "2099-03-05", calendarsOff: [], peopleOff: [], module: null },
        "2099-03-03",
      ),
    ).toBe("/agenda?modo=semana&dia=2099-03-05");
    expect(
      agendaPlaceAddress({ mode: "lista", day: null, calendarsOff: [], peopleOff: [], module: null }, "2099-03-03"),
    ).toBe("/agenda");
    expect(readCalendarsOff("publicacoes,nada,prazos,prazos")).toEqual(["publicacoes", "prazos"]);
    expect(readPeopleOff(`${ANA},x,${ANA}`)).toEqual([ANA]);
  });
});
