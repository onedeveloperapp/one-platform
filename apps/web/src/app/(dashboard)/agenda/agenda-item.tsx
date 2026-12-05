"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { Box, Button, Typography } from "@mui/material";

import SidePanel from "@/components/product/side-panel";
import StatusChip from "@/components/product/status-chip";
import NiCalendar from "@/icons/nexture/ni-calendar";
import { type AgendaMeeting, hearingCancelled, zoneWords } from "@/lib/agenda/agenda";
import {
  type AgendaBand,
  type AgendaCalendar,
  type CalendarItem,
  itemCase,
  type PublicationAsk,
} from "@/lib/agenda/calendars";
import { caseLabel } from "@/lib/cases/cases";
import type { Colleague } from "@/lib/hearings/facts";
import { KIND_KEY, MODE_KEY } from "@/lib/hearings/hearings";
import { cn } from "@/lib/utils";
import { formatCnj } from "@flyee/rules";

/**
 * Each calendar's name and colour (M7, item G): the hues of the palette on the dot, the square and an hour's block
 * (`block`, for the calendars with an hour), never on the words, which keep the text colours. Red is not a calendar's:
 * it marks only a fatal deadline whose day passed.
 */
export const CALENDAR_LOOK: Record<AgendaCalendar, { label: string; fill: string; border: string; block: string }> = {
  prazos: {
    label: "agenda-cal-prazos",
    fill: "bg-accent-3",
    border: "border-accent-3",
    block: "bg-accent-3/10 border-accent-3 hover:bg-accent-3/20",
  },
  audiencias: {
    label: "agenda-cal-audiencias",
    fill: "bg-primary",
    border: "border-primary",
    block: "bg-primary/10 border-primary hover:bg-primary/20",
  },
  reunioes: {
    label: "agenda-cal-reunioes",
    fill: "bg-accent-2",
    border: "border-accent-2",
    block: "bg-accent-2/10 border-accent-2 hover:bg-accent-2/20",
  },
  publicacoes: {
    label: "agenda-cal-publicacoes",
    fill: "bg-accent-1",
    border: "border-accent-1",
    block: "bg-accent-1/10 border-accent-1 hover:bg-accent-1/20",
  },
  recesso: {
    label: "agenda-cal-recesso",
    fill: "bg-grey-300",
    border: "border-grey-300",
    block: "bg-grey-100 border-grey-300 hover:bg-grey-200",
  },
  tarefas: {
    label: "agenda-cal-tarefas",
    fill: "bg-secondary",
    border: "border-secondary",
    block: "bg-secondary/10 border-secondary hover:bg-secondary/20",
  },
};

const ASKS_KEY: Record<PublicationAsk, string> = {
  triage: "agenda-asks-triage",
  ack: "agenda-asks-ack",
  deadline: "agenda-asks-deadline",
  hearing: "agenda-asks-hearing",
  none: "agenda-asks-none",
};

/** The colour of an item's dot: its calendar's, lighter for an internal deadline, the tone of risk for one overdue. */
export function dotOf(item: CalendarItem): string {
  if (item.overdue) return "bg-error";
  if (item.source.kind === "entry" && item.source.entry.kind === "internal") return "bg-accent-3-light";
  return CALENDAR_LOOK[item.calendar].fill;
}

export function ItemDot({ item, className }: { item: CalendarItem; className?: string }) {
  return (
    <Box
      component="span"
      aria-hidden
      className={cn("inline-block h-2 w-2 flex-none rounded-full", dotOf(item), className)}
    />
  );
}

const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** How a meeting happens, in the words the attendant's hours use (0341). */
const MEETING_MODE_KEY: Record<AgendaMeeting["mode"], string> = {
  call: "attendant-hours-mode-call",
  video: "attendant-hours-mode-video",
  office: "attendant-hours-mode-office",
};

/** How the case went on after a meeting, once decided (0350). */
const MEETING_OUTCOME_KEY: Record<NonNullable<AgendaMeeting["outcome"]>, string> = {
  seguir: "agenda-meeting-seguir",
  remarcar: "agenda-meeting-remarcar",
  faltou: "agenda-meeting-faltou",
  encerrar: "agenda-meeting-encerrar",
};

export type ItemWords = {
  /** What the item is, with its hour and its case: the line of a cell and the head of the day's panel. */
  title: string;
  /** What else the day's panel says of it, each its own part. */
  detail: string[];
  cancelled: boolean;
  done: boolean;
};

/** The words of each item, in the screen's language. */
export function useItemWords(colleagues: readonly Colleague[]): (item: CalendarItem) => ItemWords {
  const t = useTranslations("product");
  const nameOf = (id: string | null) => (id ? (colleagues.find((person) => person.id === id)?.name ?? null) : null);
  return (item) => {
    const seq = (value: number | null) => (value !== null ? caseLabel(value) : null);
    const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ");
    const source = item.source;
    if (source.kind === "publication") {
      const publication = source.publication;
      return {
        title: join(
          publication.documentType ?? (publication.kind || t("agenda-publication-default")),
          seq(publication.caseSeq),
        ),
        detail: [t(ASKS_KEY[source.asks]), publication.court, formatCnj(publication.cnj) ?? publication.cnj].filter(
          Boolean,
        ),
        cancelled: false,
        done: false,
      };
    }
    if (source.kind === "task") {
      const task = source.task;
      const owner = nameOf(task.people[0] ?? null);
      return {
        title: join(task.title, seq(task.caseSeq)),
        detail: [owner ? t("agenda-item-task-of", { name: owner }) : null].filter((part): part is string =>
          Boolean(part),
        ),
        cancelled: false,
        done: task.done,
      };
    }
    if (source.kind === "meeting") {
      const meeting = source.meeting;
      const lawyer = nameOf(meeting.people[0] ?? null);
      return {
        title: join(
          t("agenda-meeting-time", { from: item.time ?? "", to: source.endTime }),
          meeting.contact ? t("agenda-meeting", { contact: meeting.contact }) : t("agenda-meeting-unnamed"),
          seq(meeting.caseSeq),
        ),
        detail: [
          t(MEETING_MODE_KEY[meeting.mode]),
          lawyer ? t("agenda-meeting-with", { name: lawyer }) : null,
          meeting.outcome ? t(MEETING_OUTCOME_KEY[meeting.outcome]) : null,
          meeting.status === "scheduled" && meeting.blocks ? t("agenda-meeting-blocks") : null,
          meeting.byOne ? t("agenda-meeting-by-one") : null,
        ].filter((part): part is string => Boolean(part)),
        cancelled: false,
        done: false,
      };
    }
    const entry = source.entry;
    if (entry.kind === "fatal" || entry.kind === "internal") {
      const act = entry.deadline.actName ?? entry.deadline.title;
      const key = entry.kind === "fatal" ? "agenda-entry-fatal" : "agenda-entry-internal";
      return {
        title: join(`${t(key)}: ${act}`, seq(entry.deadline.caseSeq)),
        detail: [
          entry.kind === "internal" ? t("agenda-item-internal-of", { day: shortDay(entry.deadline.dueOn) }) : null,
          entry.deadline.cnj,
          entry.deadline.court,
        ].filter((part): part is string => Boolean(part)),
        cancelled: false,
        done: false,
      };
    }
    if (entry.kind === "hearing") {
      const zone = zoneWords(entry.hearing.timeZone);
      const goes = nameOf(entry.hearing.attendee);
      return {
        title: join(
          zone ? `${entry.time} (${zone})` : entry.time,
          t(KIND_KEY[entry.hearing.kind]),
          seq(entry.hearing.caseSeq),
        ),
        detail: [
          entry.hearing.mode in MODE_KEY ? t(MODE_KEY[entry.hearing.mode as keyof typeof MODE_KEY]) : null,
          goes ? t("agenda-item-goes", { name: goes }) : null,
          entry.hearing.cnj,
          entry.hearing.court,
        ].filter((part): part is string => Boolean(part)),
        cancelled: hearingCancelled(entry.hearing),
        done: false,
      };
    }
    const virtual = entry.session.kind === "virtual";
    const what =
      entry.kind === "oral"
        ? t("agenda-entry-oral")
        : t(virtual ? "agenda-entry-session-virtual" : "agenda-entry-session");
    const when = entry.kind === "oral" && entry.time ? t("agenda-entry-until", { time: entry.time }) : entry.time;
    return {
      title: join(when, what, seq(entry.session.caseSeq)),
      detail: [entry.session.cnj, entry.session.court].filter(Boolean),
      cancelled: false,
      done: false,
    };
  };
}

/** The words of a band of days with no deadline. */
export function useBandWords(): (band: AgendaBand) => string {
  const t = useTranslations("product");
  return (band) => {
    if (band.kind === "suspension") return t("agenda-band-suspension", { until: shortDay(band.until ?? band.to) });
    if (band.kind === "holiday") return t("agenda-band-holiday", { label: band.label });
    const courts = band.courts.join(", ");
    const closed = band.kind === "closed";
    return t(closed ? "agenda-band-closed" : "agenda-band-suspended", { courts, label: band.label });
  };
}

/**
 * Where an item leads: its task, the publications (one of no case yet), a meeting's card on its case or, with no case,
 * its conversation, and its case.
 */
function itemLinks(item: CalendarItem): { key: string; href: string; label: string }[] {
  const source = item.source;
  const { caseId } = itemCase(item);
  const links: { key: string; href: string; label: string }[] = [];
  if (source.kind === "task")
    links.push({ key: "task", href: `/tarefas?tarefa=${source.task.id}`, label: "agenda-item-open-task" });
  if (source.kind === "publication" && !caseId)
    links.push({ key: "publications", href: "/publicacoes", label: "agenda-item-publications" });
  if (source.kind === "meeting") {
    if (caseId) return [{ key: "meeting", href: `/casos/${caseId}#case-meeting`, label: "agenda-item-open-meeting" }];
    if (source.meeting.conversationId) {
      const href = `/atendimento?c=${source.meeting.conversationId}`;
      return [{ key: "conversation", href, label: "agenda-item-open-conversation" }];
    }
    return [];
  }
  if (caseId) links.push({ key: "case", href: `/casos/${caseId}`, label: "agenda-open-case" });
  return links;
}

/** One item whole: its calendar, what it is, what else is said of it, its state and the way to its case. */
export function ItemWhole({ item, words }: { item: CalendarItem; words: ItemWords }) {
  const t = useTranslations("product");
  const test = itemCase(item).isTest;
  return (
    <Box className="border-grey-100 flex items-start gap-3 border-t pt-3 first:border-t-0 first:pt-0">
      <ItemDot item={item} className="mt-1.5 h-2.5 w-2.5" />
      <Box className="flex min-w-0 flex-1 flex-col gap-0.5">
        <Typography variant="caption" className="text-text-secondary font-semibold">
          {t(CALENDAR_LOOK[item.calendar].label)}
        </Typography>
        <Typography variant="body2" className={cn("font-semibold", (words.cancelled || words.done) && "line-through")}>
          {words.title}
        </Typography>
        {words.detail.length > 0 ? (
          <Typography variant="caption" className="text-text-secondary">
            {words.detail.join(" · ")}
          </Typography>
        ) : null}
        <Box className="flex flex-wrap items-center gap-2 pt-1">
          {item.overdue ? <StatusChip tone="danger" label={t("agenda-item-overdue")} /> : null}
          {words.cancelled ? <StatusChip tone="neutral" label={t("agenda-entry-cancelled")} /> : null}
          {words.done ? <StatusChip tone="positive" label={t("agenda-item-task-done")} /> : null}
          {test ? <StatusChip tone="neutral" label={t("agenda-entry-test")} /> : null}
          {itemLinks(item).map((link) => (
            <Button key={link.key} size="small" variant="text" className="px-1" href={link.href} LinkComponent={Link}>
              {t(link.label)}
            </Button>
          ))}
        </Box>
      </Box>
    </Box>
  );
}

const longDay = (day: string) =>
  new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${day}T12:00:00Z`),
  );

/** The day opened at the side: its bands of no deadline, then each item whole. */
export function DayPanel({
  day,
  items,
  bands,
  colleagues,
  onClose,
}: {
  day: string;
  items: readonly CalendarItem[];
  bands: readonly AgendaBand[];
  colleagues: readonly Colleague[];
  onClose: () => void;
}) {
  const t = useTranslations("product");
  const wordsOf = useItemWords(colleagues);
  const bandWords = useBandWords();
  const title = longDay(day);
  return (
    <SidePanel
      onClose={onClose}
      closeLabel={t("agenda-close")}
      title={title.charAt(0).toUpperCase() + title.slice(1)}
      icon={<NiCalendar size="medium" />}
      tone="primary"
    >
      <Box className="flex flex-col gap-3">
        {bands.map((band) => (
          <Box key={band.key} className="bg-grey-50 text-text-secondary rounded-lg px-3 py-2 text-sm font-semibold">
            {bandWords(band)}
          </Box>
        ))}
        {items.length === 0 ? (
          <Typography variant="body2" className="text-text-secondary">
            {t("agenda-day-empty")}
          </Typography>
        ) : (
          items.map((item) => <ItemWhole key={item.id} item={item} words={wordsOf(item)} />)
        )}
      </Box>
    </SidePanel>
  );
}
