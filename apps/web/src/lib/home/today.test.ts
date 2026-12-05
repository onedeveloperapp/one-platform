import { describe, expect, it } from "vitest";

import {
  brasiliaMidnight,
  channelLabelKey,
  DEFAULT_PERIOD,
  durationMove,
  durationSaid,
  homeNumbersOf,
  homePeriodOf,
  homeWeekOf,
  lineSaid,
  nightInput,
  nightParagraphs,
  nightStart,
  oneTimelineOf,
  periodWindow,
  teamWaitsOf,
  timelineDays,
  timelineLines,
} from "@/lib/home/today";
import messages from "@flyee/content/messages/pt-BR.json";

const product = messages.product as Record<string, string>;

/** Thursday, 3 December 2026, 08:12 in Brasília. */
const MORNING = new Date("2026-12-03T11:12:00Z");

describe("the period of the Hoje's numbers", () => {
  it("is seven days unless the address chose another", () => {
    expect(homePeriodOf(undefined)).toBe(DEFAULT_PERIOD);
    expect(homePeriodOf("90-dias")).toBe("7-dias");
    expect(homePeriodOf("hoje")).toBe("hoje");
  });

  it("compares today with yesterday up to the same hour, and seven days with the seven before", () => {
    expect(brasiliaMidnight(MORNING).toISOString()).toBe("2026-12-03T03:00:00.000Z");
    expect(periodWindow("hoje", MORNING)).toEqual({
      from: new Date("2026-12-03T03:00:00Z"),
      to: MORNING,
      backDays: 1,
    });
    const week = periodWindow("7-dias", MORNING);
    expect(week.backDays).toBe(7);
    expect(week.from.toISOString()).toBe("2026-11-26T11:12:00.000Z");
    expect(periodWindow("30-dias", MORNING).backDays).toBe(30);
  });
});

describe("the numbers", () => {
  it("reads the database's answer, the channels the largest first and none at zero", () => {
    const numbers = homeNumbersOf({
      conversations: { now: 46, before: 41 },
      one_seconds: { now: 38, before: 42 },
      team_seconds: { now: null, before: 1320 },
      team_waiting: 2,
      meetings: { now: 5, before: 3 },
      leads: { now: 21, before: 15, channels: { ads: 6, none: 12, referral: 3, agency: 0 } },
    });
    expect(numbers).toMatchObject({
      conversations: { now: 46, before: 41 },
      oneSeconds: { now: 38, before: 42 },
      teamSeconds: { now: null, before: 1320 },
      teamWaiting: 2,
      meetings: { now: 5, before: 3 },
    });
    expect(numbers?.leads.channels.map((channel) => [channel.key, channel.count])).toEqual([
      ["none", 12],
      ["ads", 6],
      ["referral", 3],
    ]);
    expect(homeNumbersOf(null)).toBeNull();
    // A database that does not say the meetings leaves their card undrawn, never a zero.
    expect(homeNumbersOf({ team_waiting: 0 })?.meetings).toBeNull();
  });

  it("names every channel with words of the catalog", () => {
    for (const key of ["none", "agency", "referral", "ads", "organic", "returning_client", "other", "unknown"]) {
      expect(product[channelLabelKey(key)], key).toBeTruthy();
    }
  });

  it("says a time to answer in its unit, and how it moved in the same unit", () => {
    expect(durationSaid(38)).toEqual({ key: "home-duration-seconds", values: { count: 38 } });
    expect(durationSaid(22 * 60)).toEqual({ key: "home-duration-minutes", values: { count: 22 } });
    expect(durationSaid(3600)).toEqual({ key: "home-duration-hours", values: { hours: 1 } });
    expect(durationSaid(3900)).toEqual({ key: "home-duration-hours-minutes", values: { hours: 1, minutes: "05" } });
    // Faster is the move hoped for.
    expect(durationMove({ now: 38, before: 42 })).toEqual({
      sign: "-",
      amount: { key: "home-duration-seconds", values: { count: 4 } },
      hoped: true,
    });
    expect(durationMove({ now: 27 * 60, before: 25 * 60 })?.hoped).toBe(false);
    // A span with no answer is never compared; nothing moved is no move.
    expect(durationMove({ now: null, before: 40 })).toBeNull();
    expect(durationMove({ now: 40, before: 40 })).toBeNull();
  });
});

describe("who waits for the team", () => {
  it("reads each conversation, a reason only when ONE called a person, a reply of ONE's waiting to be sent, and a meeting nobody decided", () => {
    expect(
      teamWaitsOf({
        items: [
          { conversation_id: "c1", contact: "Marina", reason: "Quer falar com um advogado.", since: "x", late: true },
          { conversation_id: "c2", contact: "", reason: null, approval: true, since: null, late: false },
          {
            conversation_id: "c3",
            contact: "Lúcia",
            reason: null,
            approval: false,
            since: "y",
            late: true,
            meeting_id: "m1",
            case_id: "k27",
            case_seq: 27,
          },
          { contact: "Sem conversa" },
        ],
        total: 5,
      }),
    ).toEqual({
      items: [
        {
          conversationId: "c1",
          contact: "Marina",
          reason: "Quer falar com um advogado.",
          since: "x",
          late: true,
          approval: false,
          meetingId: null,
          caseId: null,
          caseSeq: null,
        },
        {
          conversationId: "c2",
          contact: "",
          reason: "",
          since: null,
          late: false,
          approval: true,
          meetingId: null,
          caseId: null,
          caseSeq: null,
        },
        {
          conversationId: "c3",
          contact: "Lúcia",
          reason: "",
          since: "y",
          late: true,
          approval: false,
          meetingId: "m1",
          caseId: "k27",
          caseSeq: 27,
        },
      ],
      total: 5,
    });
    expect(teamWaitsOf({})).toBeNull();
  });
});

describe("the week's cards", () => {
  it("never says more publications wait for the person than wait at all", () => {
    const week = homeWeekOf({
      deadlines: {
        total: 5,
        first: [{ deadline_id: "d1", title: "Réplica", case_id: "k1", seq: 22, day: "2026-12-04" }],
      },
      publications: {
        read: 7,
        owed: 2,
        owed_mine: 3,
        items: [
          {
            publication_id: "p1",
            case_id: "k8",
            seq: 8,
            category: "decisao",
            lawyers: [],
            triaged_at: "2026-12-03T10:00:00Z",
          },
        ],
      },
    });
    expect(week?.deadlines).toEqual({
      total: 5,
      first: [{ deadlineId: "d1", title: "Réplica", caseId: "k1", seq: 22, test: false, day: "2026-12-04" }],
    });
    expect(week?.publications).toMatchObject({ read: 7, owed: 2, owedMine: 2 });
    expect(week?.publications.items.map((item) => item.publicationId)).toEqual(["p1"]);
  });
});

describe("what ONE did", () => {
  const acts = [
    { kind: "resposta_conversa", at: "2026-12-03T11:02:00Z", case_id: null, seq: null, test: false },
    { kind: "resposta_conversa", at: "2026-12-03T10:50:00Z", case_id: null, seq: null, test: false },
    { kind: "texto_peca", at: "2026-12-03T09:20:00Z", case_id: "k40", seq: 40, test: false },
    { kind: "publicacao_capturada", at: "2026-12-02T23:30:00Z", case_id: "k8", seq: 8, test: true },
    { kind: "resposta_conversa", at: "2026-12-02T23:10:00Z", case_id: null, seq: null, test: false },
  ];

  it("reads the acts, and every act of the span by its kind", () => {
    const timeline = oneTimelineOf({ items: acts, total: 61, kinds: { resposta_conversa: 50, texto_peca: 11, x: 0 } });
    expect(timeline?.items).toHaveLength(5);
    expect(timeline?.kinds).toEqual({ resposta_conversa: 50, texto_peca: 11 });
    expect(timeline?.total).toBe(61);
  });

  it("makes the same work done on end one line, its case kept only when it is one act", () => {
    const timeline = oneTimelineOf({ items: acts, total: 5 })!;
    const lines = timelineLines(timeline.items, 8);
    expect(lines.map((line) => [line.kind, line.count, line.seq])).toEqual([
      ["resposta_conversa", 2, null],
      ["texto_peca", 1, 40],
      ["publicacao_capturada", 1, 8],
      ["resposta_conversa", 1, null],
    ]);
    expect(lines[2].test).toBe(true);
    expect(lineSaid(lines[0])).toEqual({
      key: "home-one-line-many",
      values: { count: 2 },
      kind: "one-work-kind-resposta-conversa",
    });
    expect(lineSaid(lines[1])).toMatchObject({ key: "home-one-line-case", values: { seq: 40 } });
    expect(timelineLines(timeline.items, 2)).toHaveLength(2);
  });

  it("puts the lines in days, today and yesterday by name, each at its hour in Brasília", () => {
    const lines = timelineLines(oneTimelineOf({ items: acts, total: 5 })!.items, 8);
    const days = timelineDays(lines, MORNING, (line) => line.kind, { today: "Hoje", yesterday: "Ontem" });
    expect(days.map((day) => [day.day, day.events.map((event) => event.time)])).toEqual([
      ["Hoje", ["08:02", "06:20"]],
      ["Ontem", ["20:30", "20:10"]],
    ]);
  });
});

describe("the night", () => {
  it("starts at 19:00 of the last working day", () => {
    // Thursday morning: Wednesday's evening.
    expect(nightStart(MORNING).toISOString()).toBe("2026-12-02T22:00:00.000Z");
    // Monday morning: Friday's.
    expect(nightStart(new Date("2026-12-07T11:00:00Z")).toISOString()).toBe("2026-12-04T22:00:00.000Z");
    // Tuesday at 21:00: that Tuesday's.
    expect(nightStart(new Date("2026-12-09T00:00:00Z")).toISOString()).toBe("2026-12-08T22:00:00.000Z");
    // Saturday afternoon: Friday's.
    expect(nightStart(new Date("2026-12-05T17:00:00Z")).toISOString()).toBe("2026-12-04T22:00:00.000Z");
  });

  it("gives the model the system's numbers in the instructions' words", () => {
    expect(
      nightInput({
        from: "a",
        to: "b",
        conversations: 9,
        oneSeconds: 38,
        teamWaiting: 2,
        called: [{ name: "Marina", reason: null }],
        work: [{ what: "Publicação lida no DJEN", times: 7 }],
        leads: 3,
        channels: [{ channel: "Anúncio", count: 1 }],
        publicationsRead: 7,
        publicationsOwed: 2,
        waiting: 8,
        late: 2,
      }),
    ).toEqual({
      janela: { de: "a", ate: "b" },
      conversas_atendidas: 9,
      mediana_resposta_one_segundos: 38,
      esperam_a_equipe_agora: 2,
      pediram_uma_pessoa: [{ nome: "Marina", motivo: null }],
      trabalho_do_one: [{ o_que: "Publicação lida no DJEN", vezes: 7 }],
      leads_novos: 3,
      leads_por_canal: [{ canal: "Anúncio", quantos: 1 }],
      publicacoes_lidas: 7,
      publicacoes_pedem_sua_ciencia_agora: 2,
      esperam_voce: 8,
      atrasadas: 2,
    });
  });

  it("keeps at most four paragraphs of what the model wrote, none blank", () => {
    expect(nightParagraphs({ paragrafos: [" Um. ", "", 3, "Dois.", "Três.", "Quatro.", "Cinco."] })).toEqual([
      "Um.",
      "Dois.",
      "Três.",
      "Quatro.",
    ]);
    expect(nightParagraphs({ paragrafos: ["x".repeat(700)] })[0]).toHaveLength(600);
    expect(nightParagraphs({})).toEqual([]);
  });
});

describe("the words of the Hoje", () => {
  it("exist in the catalog", () => {
    for (const key of [
      "home-duration-seconds",
      "home-duration-minutes",
      "home-duration-hours",
      "home-duration-hours-minutes",
      "home-one-line",
      "home-one-line-many",
      "home-one-line-case",
    ]) {
      expect(product[key], key).toBeTruthy();
    }
  });
});
