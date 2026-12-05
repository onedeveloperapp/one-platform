/**
 * A meeting with a lawyer, booked in the conversation (0350, M7's round 4, item F; the owner's concordo on the canvas,
 * 2026-12-04). Pure: what the database answers of a meeting, read; the free times as the client taps them; which of
 * them the client chose; and the words ONE writes. The times are the system's (the lawyer's hours less their Agenda),
 * never the AI's; the AI only marks, in each message, whether the person wants to talk with a lawyer and whether that
 * stops the rest.
 */

/** What the AI marks in a message (`reuniao` of `atendimento.conversa`, 0350). */
export const MEETING_MARKS = ["nao", "marcar", "marcar_e_parar", "remarcar", "desmarcar"] as const;
export type MeetingMark = (typeof MEETING_MARKS)[number];
export const isMeetingMark = (value: unknown): value is MeetingMark =>
  (MEETING_MARKS as readonly unknown[]).includes(value);

export type MeetingTime = { startsAt: string; endsAt: string };
export type MeetingMode = "call" | "video" | "office";
export type MeetingStatus = "offered" | "to_person" | "scheduled" | "done" | "cancelled";
export type MeetingOutcome = "seguir" | "remarcar" | "encerrar" | "faltou";

/** A meeting as `meeting_json` answers it. */
export type MeetingView = {
  id: string;
  status: MeetingStatus;
  blocks: boolean;
  subject: string | null;
  caseId: string | null;
  caseSeq: number | null;
  lawyerId: string | null;
  lawyer: string | null;
  lawyerIsCaseLawyer: boolean;
  offered: MeetingTime[];
  startsAt: string | null;
  endsAt: string | null;
  mode: MeetingMode | null;
  how: string | null;
  paused: boolean;
  replacesId: string | null;
  outcome: MeetingOutcome | null;
};

const STATUSES: readonly MeetingStatus[] = ["offered", "to_person", "scheduled", "done", "cancelled"];
const MODES: readonly MeetingMode[] = ["call", "video", "office"];
const OUTCOMES: readonly MeetingOutcome[] = ["seguir", "remarcar", "encerrar", "faltou"];
const text = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** The free times as the database lists them (`[{inicio, fim}]`), in order; a malformed one left out. */
export function meetingTimesOf(raw: unknown): MeetingTime[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((item) => {
      const row = (item ?? {}) as { inicio?: unknown; fim?: unknown };
      const startsAt = text(row.inicio);
      const endsAt = text(row.fim);
      return startsAt && endsAt && !Number.isNaN(Date.parse(startsAt)) && !Number.isNaN(Date.parse(endsAt))
        ? [{ startsAt, endsAt }]
        : [];
    })
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export function meetingOf(raw: unknown): MeetingView | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const id = text(row.id);
  const status = row.status as MeetingStatus;
  if (!id || !STATUSES.includes(status)) return null;
  const seq = Number(row.case_seq);
  return {
    id,
    status,
    blocks: row.blocks === true,
    subject: text(row.subject),
    caseId: text(row.case_id),
    caseSeq: Number.isInteger(seq) && seq > 0 ? seq : null,
    lawyerId: text(row.lawyer_id),
    lawyer: text(row.lawyer),
    lawyerIsCaseLawyer: row.lawyer_is_case_lawyer === true,
    offered: meetingTimesOf(row.offered),
    startsAt: text(row.starts_at),
    endsAt: text(row.ends_at),
    mode: MODES.includes(row.mode as MeetingMode) ? (row.mode as MeetingMode) : null,
    how: text(row.how),
    paused: row.paused === true,
    replacesId: text(row.replaces_id),
    outcome: OUTCOMES.includes(row.outcome as MeetingOutcome) ? (row.outcome as MeetingOutcome) : null,
  };
}

/** What the turn reads of the conversation's meetings (`conversation_meeting`); nothing when it could not be read. */
export type ConversationMeeting = { open: MeetingView | null; next: MeetingView | null; paused: number[] };

export const NO_MEETING: ConversationMeeting = { open: null, next: null, paused: [] };

export function conversationMeetingOf(raw: unknown): ConversationMeeting {
  if (!raw || typeof raw !== "object" || (raw as { ok?: unknown }).ok !== true) return NO_MEETING;
  const row = raw as { open?: unknown; next?: unknown; paused?: unknown };
  return {
    open: meetingOf(row.open),
    next: meetingOf(row.next),
    paused: (Array.isArray(row.paused) ? row.paused : [])
      .map((seq) => Number(seq))
      .filter((seq) => Number.isInteger(seq) && seq > 0),
  };
}

// ---------- Times as the client reads them (Brasília) ----------

const ZONE = "America/Sao_Paulo";
const DAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const DAY_LONG = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

/** The parts of a moment in Brasília. */
function partsOf(iso: string): { weekday: number; day: number; month: number; hour: string; minute: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: ZONE,
      weekday: "short",
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return {
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday ?? ""),
    day: Number(parts.day),
    month: Number(parts.month),
    hour: parts.hour ?? "00",
    minute: parts.minute ?? "00",
  };
}

/** A free time as the client taps it: "Qui, 5/12, 10:00" (at most the 24 characters of a list's row). */
export function timeLabel(iso: string): string {
  const at = partsOf(iso);
  return `${DAY_SHORT[at.weekday] ?? ""}, ${at.day}/${at.month}, ${at.hour}:${at.minute}`;
}

/** The day of a moment in Brasília, as the Agenda's address says a day ("2099-12-05"). */
export function brasiliaDay(iso: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year ?? ""}-${parts.month ?? ""}-${parts.day ?? ""}`;
}

/** A moment as ONE says it: "quinta, 5 de dezembro, às 10:00". */
export function momentWords(iso: string): string {
  const at = partsOf(iso);
  return `${DAY_LONG[at.weekday] ?? ""}, ${at.day} de ${MONTHS[at.month - 1] ?? ""}, às ${at.hour}:${at.minute}`;
}

// ---------- Which time the client chose ----------

/** What the client taps for none of the times: a person agrees on another. */
export const OTHER_TIME = "Outro horário";

const plain = (words: string): string =>
  words
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*[.!?;]+$/g, "");

/**
 * Which of the times offered the client's words choose: the row they tapped (its title comes back as the words), or
 * its number; "Outro horário" or its number asks a person. Null for anything else, which the conversation answers.
 * A bare number is read as a choice only while the offer is ONE's last message (`numbers`): after it, another of
 * ONE's questions may have numbered options of its own.
 */
export function chosenTime(
  words: string,
  offered: readonly MeetingTime[],
  numbers = true,
): { kind: "time"; startsAt: string } | { kind: "other" } | null {
  const said = plain(words);
  if (!said || offered.length === 0) return null;
  const byLabel = offered.find((time) => plain(timeLabel(time.startsAt)) === said);
  if (byLabel) return { kind: "time", startsAt: byLabel.startsAt };
  if (said === plain(OTHER_TIME) || said === "outro") return { kind: "other" };
  const number = numbers ? /^(?:opcao )?(\d{1,2})$/.exec(said)?.[1] : undefined;
  if (number) {
    const index = Number(number) - 1;
    if (index >= 0 && index < offered.length) return { kind: "time", startsAt: offered[index].startsAt };
    if (index === offered.length) return { kind: "other" };
  }
  return null;
}

/**
 * Whether the client's words may ask for a lawyer, a meeting, another time or none: such words go to the
 * conversation's AI before any step of the chat takes them as an answer, so ONE never reads "quero falar com o
 * advogado antes de assinar" as an answer to the question that waits. The AI decides; this only routes, and only a
 * request routes: what a passenger tells of the trip ("perdi uma reunião de trabalho", "tentei falar com a
 * companhia", "tive que remarcar o hotel") stays the answer to the question that waits. A bare "remarcar" or
 * "desmarcar" routes only while a meeting of theirs is set or offered (`meetingOn`).
 */
export function mayAskForLawyer(words: string, meetingOn = false): boolean {
  const said = plain(words);
  return (
    /\badvogad|\bdoutora?\b|\bdra?\b/.test(said) ||
    /\b(marcar|agendar|remarcar|desmarcar|cancelar|adiar) (a |o |uma |um )?(reuniao|conversa|hora|horario|atendimento|ligacao)\b/.test(
      said,
    ) ||
    /\b(quero|queria|gostaria|preciso|posso|podemos|pode|poderia|da pra|consigo|seria possivel)\b[^.?!]{0,30}\b(reuniao|conversar|falar com (alguem|uma pessoa|voces|o escritorio))\b/.test(
      said,
    ) ||
    /\breuniao com (voces|o escritorio)\b/.test(said) ||
    /\bme (liga|ligue|liguem|ligar)\b|\blig(a|ue|uem|ar) (pra|para) mim\b|\b(uma|por) ligacao\b/.test(said) ||
    (meetingOn &&
      /\b(remarcar|desmarcar|cancelar|adiar|outro (dia|horario)|nao (vou )?(poder|conseguir) (ir|participar|comparecer))\b/.test(
        said,
      ))
  );
}

/** A case paused until a meeting, as the contact's card shows it. */
export type PausedCase = { caseId: string; seq: number; since: string };

/** The meetings of a conversation as its contact card reads them (`firm_conversation_meetings`, 0350). */
export type ContactMeetings = {
  /** The ask waiting for the client's choice of a time, or for a person to agree on one. */
  open: MeetingView | null;
  /** The next meeting set. */
  next: MeetingView | null;
  /** Meetings held and not yet decided: how the case goes on after them. */
  undecided: MeetingView[];
  paused: PausedCase[];
  /** The client's messages ONE read an ask for a lawyer in, and whether it stopped the case. */
  asked: { messageId: string; blocks: boolean }[];
};

/** What `firm_conversation_meetings` answered; null when the read failed. */
export function contactMeetingsOf(raw: unknown): ContactMeetings | null {
  if (!raw || typeof raw !== "object" || (raw as { ok?: unknown }).ok !== true) return null;
  const row = raw as Record<string, unknown>;
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  return {
    open: meetingOf(row.open),
    next: meetingOf(row.next),
    undecided: list(row.undecided).flatMap((item) => {
      const meeting = meetingOf(item);
      return meeting ? [meeting] : [];
    }),
    paused: list(row.paused).flatMap((item) => {
      const pause = (item ?? {}) as Record<string, unknown>;
      return text(pause.case_id) && typeof pause.seq === "number" && text(pause.since)
        ? [{ caseId: String(pause.case_id), seq: pause.seq, since: String(pause.since) }]
        : [];
    }),
    asked: list(row.asked).flatMap((item) => {
      const ask = (item ?? {}) as Record<string, unknown>;
      return text(ask.message_id) ? [{ messageId: String(ask.message_id), blocks: ask.blocks === true }] : [];
    }),
  };
}

/** A case's meetings as its card reads them (`firm_case_meeting`, 0350): the contact card's shape, of the case alone. */
export type CaseMeetings = ContactMeetings & {
  /** When the first meeting held goes to "Esperando você", if nobody chose how the case goes on by then. */
  waitsFrom: string | null;
};

/** What `firm_case_meeting` answered; null when the read failed. */
export function caseMeetingsOf(raw: unknown): CaseMeetings | null {
  const meetings = contactMeetingsOf(raw);
  if (!meetings) return null;
  return { ...meetings, waitsFrom: text((raw as Record<string, unknown>).waits_from) };
}

// ---------- What ONE writes ----------

/** The numbered list the client taps (WhatsApp shows it as a list: `choicesOf` of @flyee/whatsapp/rules). */
const timesList = (times: readonly MeetingTime[]): string =>
  [...times.map((time) => timeLabel(time.startsAt)), OTHER_TIME]
    .map((label, index) => `${index + 1}. ${label}`)
    .join("\n");

/** Who the client talks with, as ONE introduces them. */
const lawyerWords = (meeting: MeetingView): string =>
  meeting.lawyer
    ? meeting.lawyerIsCaseLawyer
      ? `${meeting.lawyer}, que cuida do seu caso,`
      : `${meeting.lawyer}, do escritório,`
    : "O escritório";

export const PAUSE_WORDS = "O seu caso fica parado até essa conversa: não peço documentos nem assinatura até lá.";

/**
 * The free times offered, as ONE writes them: at the client's ask (paused or not), again because the time chosen was
 * taken, or because they asked another time for a meeting set; or at the firm's word after a meeting (another time,
 * the client did not come) or before it (the time set has to change).
 */
export function offerMessage(
  meeting: MeetingView,
  why: "ask" | "taken" | "move" | "firm_again" | "missed" | "firm_move",
  options: { pausedNow?: boolean; firstName?: string | null; movedFrom?: string | null } = {},
): string {
  const list = timesList(meeting.offered);
  const hello = options.firstName ? `Oi, ${options.firstName}. ` : "Oi. ";
  const who = meeting.lawyer ?? "o advogado";
  switch (why) {
    case "taken":
      return `Esse horário acabou de ser ocupado. Estes ainda estão livres:\n${list}`;
    case "move":
      return options.movedFrom
        ? `Claro. Estes são os horários livres de ${who}. A conversa de ${momentWords(options.movedFrom)} continua marcada até você escolher outra:\n${list}`
        : `Claro. Estes são os horários livres de ${who}:\n${list}`;
    case "firm_again":
      return `${hello}Vamos marcar outra conversa com ${who}. Estes horários estão livres:\n${list}`;
    case "missed":
      return `${hello}A conversa com ${who} não aconteceu. Se quiser marcar outra, estes horários estão livres:\n${list}`;
    case "firm_move":
      return options.movedFrom
        ? `${hello}A conversa de ${momentWords(options.movedFrom)} com ${who} precisa mudar. Estes horários estão livres:\n${list}`
        : `${hello}Vamos marcar outro horário para a sua conversa com ${who}. Estes estão livres:\n${list}`;
    default:
      return options.pausedNow
        ? `Combinado. ${PAUSE_WORDS} ${lawyerWords(meeting)} tem estes horários livres:\n${list}`
        : `Claro. ${lawyerWords(meeting)} tem estes horários livres. Qual fica melhor?\n${list}`;
  }
}

/** How long before a meeting ONE reminds it (the setting `meeting_remind_hours`, 24 unless the operator changed it). */
export const REMIND_HOURS = 24;

/** The time set, as ONE confirms it. */
export function bookedMessage(meeting: MeetingView, now: Date = new Date()): string {
  if (!meeting.startsAt) return "Marcado.";
  const parts = [
    `Marcado: ${momentWords(meeting.startsAt)}, com ${meeting.lawyer ?? "o advogado"}${meeting.how ? `, ${meeting.how}` : ""}.`,
  ];
  if (Date.parse(meeting.startsAt) - now.getTime() > REMIND_HOURS * 3_600_000)
    parts.push("Um dia antes eu lembro você.");
  if (meeting.paused) parts.push("Depois da conversa, o escritório diz por aqui como o caso segue.");
  else if (meeting.caseId) parts.push("Enquanto isso, o seu caso segue normalmente.");
  return parts.join(" ");
}

/** No free time ONE can offer, or the client asked another: a person agrees on it. */
export function toPersonMessage(pausedNow: boolean, other = false): string {
  if (other) return "Certo. Uma pessoa do escritório vai combinar outro horário com você por aqui.";
  return pausedNow
    ? `Combinado. ${PAUSE_WORDS} Uma pessoa do escritório vai combinar o horário com você por aqui.`
    : "Uma pessoa do escritório vai combinar o horário da conversa com você por aqui.";
}

/** Whether one of ONE's messages is an offer of free times: its last line is "Outro horário", numbered. */
export const isOfferMessage = (text: string): boolean => {
  const lines = text.trimEnd().split("\n");
  return (
    lines.length > 1 && /^\d{1,2}\. /.test(lines[lines.length - 1]) && lines[lines.length - 1].endsWith(OTHER_TIME)
  );
};

/** The client asked to call off a meeting, and none is set nor asked. */
export const NOTHING_TO_CANCEL = "Não encontrei conversa marcada com o advogado. Se quiser marcar uma, é só dizer.";

/** The client called off the meeting, or their ask. */
export function cancelledMessage(meeting: MeetingView, stillPaused: boolean): string {
  const first =
    meeting.status === "scheduled" || meeting.startsAt
      ? `Desmarquei a conversa de ${meeting.startsAt ? momentWords(meeting.startsAt) : "hoje"}.`
      : "Tudo bem, não marquei a conversa.";
  return stillPaused
    ? `${first} O seu caso segue parado: o escritório fala com você por aqui sobre como ele segue.`
    : `${first} Se quiser marcar outra, é só dizer.`;
}

/** The lawyer chose to go on after the meeting. */
export function goOnMessage(firstName: string | null, lawyer: string | null): string {
  return `${firstName ? `Oi, ${firstName}. ` : "Oi. "}Depois da conversa${lawyer ? ` com ${lawyer}` : ""}, o seu caso segue de onde parou.`;
}

/** Why ONE calls a person about a meeting, as the conversation's card says it. */
export function meetingCallReason(
  why: "other" | "no_time" | "no_lawyer" | "cancelled_paused" | "approval",
  lawyer: string | null,
): string {
  switch (why) {
    case "other":
      return `A pessoa pediu outro horário para conversar${lawyer ? ` com ${lawyer}` : " com um advogado"}: combine o horário e marque na ficha do contato.`;
    case "no_time":
      return "A pessoa quer conversar com um advogado, e nenhum tem horário livre nos próximos dias: combine o horário e marque na ficha do contato.";
    case "no_lawyer":
      return "A pessoa quer conversar com um advogado, e nenhum advogado do escritório tem horário de reunião no ONE: combine o horário e marque na ficha do contato.";
    case "cancelled_paused":
      return "A pessoa desmarcou a conversa com o advogado, e o caso segue pausado: diga como ele segue.";
    default:
      return "A pessoa quer conversar com um advogado: o escritório confere as respostas do ONE, então marque o horário na ficha do contato.";
  }
}

/** What the conversation's AI reads of the meetings (0350): the one set, the times offered, the cases paused. */
export function meetingForModel(meeting: ConversationMeeting): Record<string, unknown> {
  const next = meeting.next;
  return {
    ...(next?.startsAt
      ? { reuniao_marcada: { quando: momentWords(next.startsAt), com: next.lawyer, como: next.how } }
      : {}),
    ...(meeting.open?.status === "offered" && meeting.open.offered.length > 0
      ? { horarios_oferecidos: meeting.open.offered.map((time) => timeLabel(time.startsAt)) }
      : {}),
  };
}
