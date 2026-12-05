import {
  bookedMessage,
  brasiliaDay,
  cancelledMessage,
  caseMeetingsOf,
  chosenTime,
  contactMeetingsOf,
  conversationMeetingOf,
  goOnMessage,
  isOfferMessage,
  mayAskForLawyer,
  meetingCallReason,
  meetingForModel,
  meetingOf,
  type MeetingView,
  momentWords,
  NO_MEETING,
  NOTHING_TO_CANCEL,
  offerMessage,
  OTHER_TIME,
  timeLabel,
  toPersonMessage,
} from "./meetings";
import { describe, expect, it } from "vitest";

// Thursday 5/12/2030 10:00 in Brasília is 13:00 UTC.
const THU_10 = "2030-12-05T13:00:00+00:00";
const THU_1045 = "2030-12-05T13:45:00+00:00";
const FRI_14 = "2030-12-06T17:00:00+00:00";

const raw = {
  id: "m1",
  status: "offered",
  blocks: true,
  subject: "antes de assinar a procuração",
  case_id: "c1",
  case_seq: 41,
  lawyer_id: "u1",
  lawyer: "Caio Rocha",
  lawyer_is_case_lawyer: true,
  offered: [
    { inicio: FRI_14, fim: "2030-12-06T17:30:00+00:00" },
    { inicio: THU_10, fim: "2030-12-05T13:30:00+00:00" },
    { inicio: THU_1045, fim: "2030-12-05T14:15:00+00:00" },
    { inicio: "nunca", fim: "x" },
  ],
  starts_at: null,
  ends_at: null,
  mode: null,
  how: null,
  paused: true,
  replaces_id: null,
  outcome: null,
};

const meeting = meetingOf(raw) as MeetingView;
const booked: MeetingView = {
  ...meeting,
  status: "scheduled",
  offered: [],
  startsAt: FRI_14,
  endsAt: "2030-12-06T17:30:00+00:00",
  mode: "office",
  how: "no escritório, Rua das Flores, nº 100, Centro, Goiânia/GO",
};

describe("what the database answers of a meeting", () => {
  it("reads the meeting, its free times in order and a malformed one left out", () => {
    expect(meeting.offered.map((time) => time.startsAt)).toEqual([THU_10, THU_1045, FRI_14]);
    expect(meeting).toMatchObject({ id: "m1", caseSeq: 41, lawyer: "Caio Rocha", blocks: true, paused: true });
  });

  it("refuses what is no meeting", () => {
    expect(meetingOf(null)).toBeNull();
    expect(meetingOf({ id: "m1", status: "maybe" })).toBeNull();
  });

  it("reads the conversation's meetings, and nothing when the read failed", () => {
    expect(conversationMeetingOf({ ok: true, open: raw, next: null, paused: [41, "x", 0] })).toMatchObject({
      open: { id: "m1" },
      next: null,
      paused: [41],
    });
    expect(conversationMeetingOf({ ok: false })).toBe(NO_MEETING);
  });

  it("reads the contact's card and the case's card in one shape, a malformed pause left out", () => {
    const answer = {
      ok: true,
      open: null,
      next: null,
      undecided: [raw, { id: "x" }],
      paused: [{ case_id: "k1", seq: 41, since: "2030-12-04T12:00:00Z", meeting_id: "m1" }, { case_id: "k2" }],
      asked: [],
      waits_from: "2030-12-07T03:00:00+00:00",
    };
    expect(contactMeetingsOf(answer)).toMatchObject({
      undecided: [{ id: "m1" }],
      paused: [{ caseId: "k1", seq: 41, since: "2030-12-04T12:00:00Z" }],
    });
    expect(caseMeetingsOf(answer)).toMatchObject({ undecided: [{ id: "m1" }], waitsFrom: "2030-12-07T03:00:00+00:00" });
    expect(caseMeetingsOf({ ...answer, waits_from: null })?.waitsFrom).toBeNull();
    expect(caseMeetingsOf({ ok: false, code: "not_found" })).toBeNull();
  });
});

describe("the times as the client reads them", () => {
  it("labels a free time in Brasília, short enough for a list's row", () => {
    expect(timeLabel(THU_10)).toBe("Qui, 5/12, 10:00");
    expect(timeLabel(FRI_14)).toBe("Sex, 6/12, 14:00");
    expect(timeLabel(FRI_14).length).toBeLessThanOrEqual(24);
  });

  it("says a moment in words", () => {
    expect(momentWords(FRI_14)).toBe("sexta, 6 de dezembro, às 14:00");
  });

  it("says the day of the Agenda in Brasília, also late at night when it is already tomorrow in UTC", () => {
    expect(brasiliaDay(FRI_14)).toBe(FRI_14.slice(0, 10));
    expect(brasiliaDay("2099-12-06T01:30:00Z")).toBe("2099-12-05");
  });
});

describe("which time the client chose", () => {
  it("takes the row they tapped, by its title", () => {
    expect(chosenTime("Qui, 5/12, 10:45", meeting.offered)).toEqual({ kind: "time", startsAt: THU_1045 });
    expect(chosenTime("  qui, 5/12, 10:00. ", meeting.offered)).toEqual({ kind: "time", startsAt: THU_10 });
  });

  it("takes its number, and the last number as another time", () => {
    expect(chosenTime("3", meeting.offered)).toEqual({ kind: "time", startsAt: FRI_14 });
    expect(chosenTime("4", meeting.offered)).toEqual({ kind: "other" });
    expect(chosenTime(OTHER_TIME, meeting.offered)).toEqual({ kind: "other" });
    expect(chosenTime("outro horario", meeting.offered)).toEqual({ kind: "other" });
  });

  it("leaves anything else to the conversation", () => {
    expect(chosenTime("5", meeting.offered)).toBeNull();
    expect(chosenTime("pode ser na sexta de manhã?", meeting.offered)).toBeNull();
    expect(chosenTime("1", [])).toBeNull();
  });

  it("reads a bare number only while the offer is ONE's last message", () => {
    expect(chosenTime("2", meeting.offered, false)).toBeNull();
    expect(chosenTime("Qui, 5/12, 10:45", meeting.offered, false)).toEqual({ kind: "time", startsAt: THU_1045 });
    expect(isOfferMessage(offerMessage(meeting, "ask"))).toBe(true);
    expect(isOfferMessage(["Qual o seu estado civil?", "1. Solteira", "2. Casada"].join("\n"))).toBe(false);
    expect(isOfferMessage(OTHER_TIME)).toBe(false);
  });
});

describe("words that may ask for a lawyer go to the AI first", () => {
  it.each([
    "Quero falar com o advogado antes de assinar",
    "dá pra marcar uma conversa?",
    "Preciso falar com a doutora",
    "Consigo remarcar a reunião?",
    "pode me ligar amanhã?",
    "Queria uma reunião com vocês",
    "quero desmarcar a conversa",
  ])("%s", (words) => {
    expect(mayAskForLawyer(words)).toBe(true);
  });

  it.each([
    "Sim, sou eu mesma",
    "meu CPF está certo",
    "Não tenho o comprovante",
    "ok",
    // What a passenger tells of the trip, as the answer to a question of their account (0235).
    "Perdi uma reunião de trabalho",
    "Tentei falar com a companhia e ninguém atendeu",
    "Tive que remarcar o hotel",
    "Liguei para a central duas vezes",
  ])("%s goes on as an answer", (words) => {
    expect(mayAskForLawyer(words)).toBe(false);
  });

  it("takes a bare remarcar or desmarcar as an ask only while a meeting is set or offered", () => {
    expect(mayAskForLawyer("quero desmarcar")).toBe(false);
    expect(mayAskForLawyer("quero desmarcar", true)).toBe(true);
    expect(mayAskForLawyer("não vou poder ir", true)).toBe(true);
  });
});

describe("what ONE writes", () => {
  it("offers the times as a list the client taps, the pause said when it started", () => {
    const words = offerMessage(meeting, "ask", { pausedNow: true });
    expect(words).toBe(
      "Combinado. O seu caso fica parado até essa conversa: não peço documentos nem assinatura até lá. " +
        "Caio Rocha, que cuida do seu caso, tem estes horários livres:\n" +
        "1. Qui, 5/12, 10:00\n2. Qui, 5/12, 10:45\n3. Sex, 6/12, 14:00\n4. Outro horário",
    );
    expect(offerMessage({ ...meeting, lawyerIsCaseLawyer: false }, "ask")).toMatch(
      /^Claro\. Caio Rocha, do escritório, tem estes horários livres\. Qual fica melhor\?\n1\./,
    );
  });

  it("offers them again when a time was taken, moved, or the firm asked", () => {
    expect(offerMessage(meeting, "taken")).toMatch(/^Esse horário acabou de ser ocupado\./);
    expect(offerMessage(meeting, "move", { movedFrom: FRI_14 })).toContain(
      "A conversa de sexta, 6 de dezembro, às 14:00 continua marcada até você escolher outra",
    );
    expect(offerMessage(meeting, "missed", { firstName: "Lúcia" })).toMatch(
      /^Oi, Lúcia\. A conversa com Caio Rocha não aconteceu\./,
    );
    expect(offerMessage(meeting, "firm_again")).toMatch(/^Oi\. Vamos marcar outra conversa com Caio Rocha\./);
  });

  it("confirms the time, the reminder said only when a day is left before it", () => {
    const now = new Date("2030-12-04T12:00:00Z");
    expect(bookedMessage(booked, now)).toBe(
      "Marcado: sexta, 6 de dezembro, às 14:00, com Caio Rocha, no escritório, Rua das Flores, nº 100, Centro, " +
        "Goiânia/GO. Um dia antes eu lembro você. Depois da conversa, o escritório diz por aqui como o caso segue.",
    );
    expect(bookedMessage({ ...booked, paused: false }, new Date("2030-12-06T09:00:00Z"))).toBe(
      "Marcado: sexta, 6 de dezembro, às 14:00, com Caio Rocha, no escritório, Rua das Flores, nº 100, Centro, " +
        "Goiânia/GO. Enquanto isso, o seu caso segue normalmente.",
    );
  });

  it("follows the copy rules in every message", () => {
    const all = [
      offerMessage(meeting, "ask", { pausedNow: true }),
      offerMessage(meeting, "ask"),
      offerMessage(meeting, "taken"),
      offerMessage(meeting, "move", { movedFrom: FRI_14 }),
      offerMessage(meeting, "firm_again", { firstName: "Lúcia" }),
      offerMessage(meeting, "missed"),
      offerMessage(meeting, "firm_move", { movedFrom: FRI_14 }),
      bookedMessage(booked),
      toPersonMessage(true),
      toPersonMessage(false),
      toPersonMessage(false, true),
      cancelledMessage(booked, true),
      cancelledMessage(meeting, false),
      goOnMessage("Lúcia", "Caio Rocha"),
      NOTHING_TO_CANCEL,
      ...(["other", "no_time", "no_lawyer", "cancelled_paused", "approval"] as const).map((why) =>
        meetingCallReason(why, "Caio Rocha"),
      ),
    ];
    for (const words of all) expect(words).not.toMatch(/[–—!]|(?![©→])\p{Extended_Pictographic}/u);
  });
});

describe("what the conversation's AI reads", () => {
  it("the meeting set and the times waiting for a choice, never more", () => {
    expect(meetingForModel({ open: meeting, next: booked, paused: [41] })).toEqual({
      reuniao_marcada: {
        quando: "sexta, 6 de dezembro, às 14:00",
        com: "Caio Rocha",
        como: "no escritório, Rua das Flores, nº 100, Centro, Goiânia/GO",
      },
      horarios_oferecidos: ["Qui, 5/12, 10:00", "Qui, 5/12, 10:45", "Sex, 6/12, 14:00"],
    });
    expect(meetingForModel(NO_MEETING)).toEqual({});
  });
});
