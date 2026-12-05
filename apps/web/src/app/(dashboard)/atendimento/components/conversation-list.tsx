"use client";

import FiltersMenu from "./filters-menu";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Card,
  CardContent,
  FormControl,
  Input,
  InputAdornment,
  List,
  ListItem,
  ListItemButton,
  Typography,
} from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import StatusChip from "@/components/product/status-chip";
import { TILE_TONE, type TileTone } from "@/components/product/tile-tone";
import IllustrationSupport from "@/icons/illustrations/illustration-support";
import NiSearch from "@/icons/nexture/ni-search";
import NiUser from "@/icons/nexture/ni-user";
import { firstNameOf } from "@/lib/cases/cases";
import { cn } from "@/lib/utils";
import { type ConversationSummary, type InboxState, initialsOf, rowStatus } from "@/lib/whatsapp/conversations";
import { searchInbox } from "@/lib/whatsapp/inbox-actions";
import {
  conversationHref,
  INBOX_TABS,
  type InboxCounts,
  inboxHref,
  type InboxPlace,
  type InboxView,
  roomHref,
} from "@/lib/whatsapp/inbox-list";

type Ready = Extract<InboxState, { kind: "ready" }>;

/** What a search found: the list under it, for the place it was made in. */
type Searched = {
  text: string;
  key: string;
  conversations: ConversationSummary[];
  total: number;
  counts: InboxCounts;
};

/** The empty state of a tab or a view that waits says the good news; any other says the view holds nothing. */
const EMPTY_TITLE: Partial<Record<InboxView, string>> = {
  "com-one": "inbox-empty-com-one",
  "esperando-voce": "inbox-empty-esperando-voce",
  "longa-espera": "inbox-empty-longa-espera",
  minhas: "inbox-empty-minhas",
  esperando: "inbox-empty-esperando",
  fechando: "inbox-empty-fechando",
  chamou: "inbox-empty-chamou",
  resposta: "inbox-empty-resposta",
};

/** The round of a person in the list, tinted by who they are, so the eye finds the same person again. */
const ROUND_TONES: readonly TileTone[] = ["accent-3", "accent-2", "accent-4", "secondary", "accent-1", "primary"];

export function roundToneOf(id: string): TileTone {
  let sum = 0;
  for (const char of id) sum = (sum + char.charCodeAt(0)) % 997;
  return ROUND_TONES[sum % ROUND_TONES.length];
}

/** A person's round: their initials, or the person icon for a number with no name. */
export function PersonRound({ id, name, size = "medium" }: { id: string; name: string; size?: "medium" | "large" }) {
  const initials = initialsOf(name);
  return (
    <Box
      component="span"
      aria-hidden
      className={cn(
        "text-text-primary flex flex-none items-center justify-center rounded-full font-bold",
        size === "large" ? "h-11 w-11 text-sm" : "h-10 w-10 text-[13px]",
        TILE_TONE[roundToneOf(id)].bg,
      )}
    >
      {initials || <NiUser size="small" />}
    </Box>
  );
}

const placeKey = (place: InboxPlace) =>
  [place.view, place.sort, place.module ?? "", place.person ?? "", place.area ?? ""].join("|");

/**
 * The firm's conversations, beside the one being answered (the canvas the owner approved on 2026-12-03): the tabs of
 * who answers (every conversation, the ones ONE answers alone, the ones waiting for somebody of the firm), the search
 * that also reads the messages, the "Filtros" menu with the other views and the list by person or area, the rows with
 * where each stands, and the team's rooms under them. The view, the order and the filters go in the address; a search
 * goes in the request's body and is asked again each time the page is read.
 */
export default function ConversationList({ ready }: { ready: Ready }) {
  const t = useTranslations("product");
  const router = useRouter();
  const module = ready.scope.current?.key ?? null;
  const selectedId = ready.selected?.conversation.id ?? null;
  const roomId = ready.room?.id ?? null;
  const [routing, startRouting] = useTransition();

  // The place the person asked for, shown at once while the page reads it.
  const readyPlace: InboxPlace = {
    view: ready.view,
    sort: ready.sort,
    module,
    person: ready.filters.person,
    area: ready.filters.area,
  };
  const readyKey = placeKey(readyPlace);
  const [place, setPlace] = useState<InboxPlace>(readyPlace);
  useEffect(() => {
    setPlace({
      view: ready.view,
      sort: ready.sort,
      module,
      person: ready.filters.person,
      area: ready.filters.area,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readyKey]);

  const [search, setSearch] = useState("");
  const [searched, setSearched] = useState<Searched | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  /** What was asked last: an answer to an older question is not the list's. */
  const asked = useRef(0);

  const runSearch = useCallback(async (text: string, at: InboxPlace) => {
    const turn = (asked.current += 1);
    if (text.trim() === "") {
      setSearched(null);
      setSearchBusy(false);
      setSearchFailed(false);
      return;
    }
    setSearchBusy(true);
    let answer: Awaited<ReturnType<typeof searchInbox>>;
    try {
      answer = await searchInbox({ ...at, search: text });
    } catch {
      answer = { ok: false };
    }
    if (turn !== asked.current) return;
    setSearchBusy(false);
    if (!answer.ok) {
      setSearchFailed(true);
      return;
    }
    setSearchFailed(false);
    setSearched({ text, key: placeKey(at), ...answer.list });
  }, []);

  // The page was read again (the screen following the database, a conversation opened, a message sent): a search in
  // course is asked again too, under the place the page now has.
  const firstList = useRef(ready.conversations);
  useEffect(() => {
    if (firstList.current === ready.conversations) return;
    firstList.current = ready.conversations;
    if (search.trim() !== "") void runSearch(search, readyPlace);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready.conversations]);

  const go = (next: Partial<InboxPlace>) => {
    const target = { ...place, ...next };
    setPlace(target);
    startRouting(() => {
      router.replace(
        selectedId ? conversationHref(selectedId, target) : roomId ? roomHref(roomId, target) : inboxHref(target),
        { scroll: false },
      );
    });
    if (search.trim() !== "") void runSearch(search, target);
  };

  const onSearch = (text: string) => {
    setSearch(text);
    void runSearch(text, place);
  };

  // A search is the list once its answer is for what the bar now shows; the page's list otherwise.
  const searching = search.trim() !== "";
  const current = searching && searched && searched.key === placeKey(place) ? searched : null;
  const conversations = searching ? (current?.conversations ?? []) : ready.conversations;
  const total = searching ? (current?.total ?? 0) : ready.total;
  const counts = current?.counts ?? ready.counts;
  const stale = routing || placeKey(place) !== readyKey || (searching && (!current || searchBusy));
  const shown = conversations.length;
  const cappedKey = place.sort === "oldest" ? "inbox-list-capped-oldest" : "inbox-list-capped";
  const filtersOn =
    Number(!INBOX_TABS.includes(place.view as (typeof INBOX_TABS)[number])) +
    Number(Boolean(place.person)) +
    Number(Boolean(place.area));

  const emptyKey = searching ? "inbox-search-empty-title" : (EMPTY_TITLE[place.view] ?? "inbox-empty-view");
  const now = Date.now();

  return (
    <Card component="section" aria-labelledby="inbox-list" aria-busy={stale || undefined}>
      <CardContent className="flex flex-col gap-3">
        <Typography id="inbox-list" variant="h6" component="h2" className="mb-0">
          {t("inbox-list-title")}
        </Typography>

        {/* The tabs of who answers: each the view it counts, the one in sight pressed. */}
        <Box role="group" aria-label={t("inbox-tabs-label")} className="bg-grey-50 flex gap-1 rounded-xl p-1">
          {INBOX_TABS.map((key) => {
            const on = place.view === key;
            return (
              <ButtonBase
                key={key}
                aria-pressed={on}
                onClick={() => go({ view: key })}
                className={cn(
                  "h-10 min-w-0 flex-1 gap-1.5 rounded-[9px] px-2 text-[13px]",
                  key === "esperando-voce" ? "flex-[1.3]" : null,
                  on
                    ? "bg-background-paper text-text-primary font-bold shadow-sm"
                    : "text-text-secondary font-semibold",
                )}
              >
                <span className="truncate">
                  {key === "esperando-voce"
                    ? t("inbox-tab-esperando-voce")
                    : t(`inbox-tab-${key}`, { count: counts[key] })}
                </span>
                {key === "esperando-voce" && counts[key] > 0 ? (
                  <span className="bg-accent-3/20 text-text-primary min-w-[18px] flex-none rounded-[9px] px-1.5 text-xs leading-[18px] font-bold">
                    {counts[key]}
                  </span>
                ) : null}
              </ButtonBase>
            );
          })}
        </Box>

        <Box className="flex gap-2">
          <FormControl variant="standard" className="outlined min-w-0 flex-1">
            <Input
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder={t("inbox-search-placeholder")}
              inputProps={{ "aria-label": t("inbox-search-placeholder"), maxLength: 120 }}
              startAdornment={
                <InputAdornment position="start">
                  <NiSearch size="small" className="text-text-secondary" />
                </InputAdornment>
              }
            />
          </FormControl>
          <FiltersMenu
            place={place}
            counts={counts}
            team={ready.team}
            areas={ready.areas}
            me={ready.me.id}
            longWaitHours={ready.longWaitHours}
            on={filtersOn}
            onPlace={go}
          />
        </Box>

        {searchFailed ? (
          <Alert
            severity="error"
            className="neutral bg-background-paper/60!"
            action={
              <Button color="inherit" size="small" onClick={() => void runSearch(search, place)}>
                {t("inbox-retry")}
              </Button>
            }
          >
            {t("inbox-search-failed")}
          </Alert>
        ) : null}

        {searching && current && shown > 0 ? (
          <Typography variant="body2" className="text-text-secondary">
            {t("inbox-list-found", { count: total })}
          </Typography>
        ) : null}

        {shown === 0 ? (
          stale ? null : (
            <EmptyState
              illustration={<IllustrationSupport />}
              title={t(emptyKey)}
              description={searching ? t("inbox-search-empty-body") : t("inbox-empty-view-body")}
              framed={false}
              titleAs="h3"
              action={
                searching
                  ? { label: t("inbox-search-clear"), onClick: () => onSearch("") }
                  : place.view !== "todas" || place.person || place.area
                    ? { label: t("inbox-view-all"), onClick: () => go({ view: "todas", person: null, area: null }) }
                    : undefined
              }
            />
          )
        ) : (
          <List
            disablePadding
            className={cn("-mx-1.5 flex flex-col gap-0.5 transition-opacity", stale && "opacity-60")}
          >
            {conversations.map((conversation) => (
              <ConversationRow
                key={conversation.id}
                conversation={conversation}
                href={conversationHref(conversation.id, place)}
                selected={conversation.id === selectedId}
                me={ready.me.id}
                now={now}
              />
            ))}
          </List>
        )}

        {shown > 0 && shown < total ? (
          <Typography variant="body2" className="text-text-secondary">
            {t(cappedKey, { shown, total })}
          </Typography>
        ) : null}

        <RoomsBlock ready={ready} place={place} />
      </CardContent>
    </Card>
  );
}

/** One conversation of the list: who, when, what was said last and by whom, and where it stands. */
function ConversationRow({
  conversation,
  href,
  selected,
  me,
  now,
}: {
  conversation: ConversationSummary;
  href: string;
  selected: boolean;
  me: string;
  now: number;
}) {
  const t = useTranslations("product");
  const status = rowStatus(conversation, me, now);
  // A reminder of the firm's bills says only that it went to who does not read the books.
  const shownPreview = conversation.previewReminder ? t("inbox-reminder-sent") : conversation.preview;
  const preview = shownPreview
    ? conversation.lastBy === "one"
      ? t("inbox-preview-one", { text: shownPreview })
      : conversation.lastBy === "person" && conversation.lastByName
        ? t("inbox-preview-by", { name: firstNameOf(conversation.lastByName), text: shownPreview })
        : conversation.lastDirection === "out"
          ? t("inbox-preview-out", { text: shownPreview })
          : shownPreview
    : null;
  return (
    <ListItem disablePadding>
      <ListItemButton
        href={href}
        LinkComponent={Link}
        selected={selected}
        aria-current={selected ? "true" : undefined}
        className="flex items-start gap-2.5 rounded-2xl p-2.5"
      >
        <PersonRound id={conversation.id} name={conversation.name} />
        <Box className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <Box className="flex items-baseline gap-2">
            <Typography variant="subtitle2" component="span" className="min-w-0 flex-1 truncate">
              {conversation.name}
            </Typography>
            {conversation.lastLabel ? (
              <Typography variant="caption" component="span" className="text-text-secondary flex-none">
                {conversation.lastLabel}
              </Typography>
            ) : null}
          </Box>
          {preview ? (
            <Typography
              variant="body2"
              component="span"
              className={cn("truncate text-[13px]", selected ? "text-text-primary" : "text-text-secondary")}
            >
              {preview}
            </Typography>
          ) : null}
          <Box className="flex flex-wrap items-center gap-1.5">
            {conversation.replyWaiting ? (
              <StatusChip label={t("inbox-reply-chip")} tone="attention" />
            ) : status.kind === "waits-person" ? (
              <StatusChip label={t("inbox-chip-waits-person")} tone="attention" />
            ) : status.kind === "meeting" ? (
              <StatusChip label={t("inbox-chip-meeting")} tone="attention" />
            ) : status.kind === "long-wait" ? (
              <StatusChip label={t("inbox-chip-long-wait", { hours: status.hours })} tone="attention" />
            ) : status.kind === "with" ? (
              <StatusChip label={t("inbox-chip-with", { name: status.name })} tone="neutral" />
            ) : status.kind === "mine" ? (
              <StatusChip label={t("inbox-chip-mine")} tone="primary" />
            ) : status.kind === "one" ? (
              <StatusChip label={t("inbox-chip-one")} tone="neutral" />
            ) : null}
            {conversation.areaName ? <StatusChip label={conversation.areaName} tone="neutral" /> : null}
            {conversation.fromAd ? <StatusChip label={t("inbox-chip-ad")} tone="neutral" /> : null}
            {conversation.test ? <StatusChip label={t("inbox-test-chip")} tone="info" /> : null}
            {conversation.optedOut ? <StatusChip label={t("inbox-opted-out")} tone="neutral" /> : null}
            {conversation.unread > 0 ? (
              <span
                className="bg-primary min-w-[20px] rounded-lg px-1.5 text-center text-xs leading-5 font-bold text-white"
                aria-label={t("inbox-unread", { count: conversation.unread })}
              >
                {conversation.unread}
              </span>
            ) : null}
          </Box>
        </Box>
      </ListItemButton>
    </ListItem>
  );
}

/** The team's rooms the person is in (0329), each opening beside the list, with what waits in it. */
function RoomsBlock({ ready, place }: { ready: Ready; place: InboxPlace }) {
  const t = useTranslations("product");
  const rooms = ready.rooms;
  return (
    <Box
      component="section"
      aria-labelledby="inbox-rooms"
      className="border-grey-100 flex flex-col gap-1.5 border-t pt-3"
    >
      <Box className="flex items-center justify-between gap-2">
        <Typography id="inbox-rooms" variant="subtitle2" component="h3" className="mb-0">
          {t("inbox-rooms-open")}
        </Typography>
        {rooms?.manages && !ready.supportVisit ? (
          <Button href="/atendimento/salas?nova=1" LinkComponent={Link} variant="text" size="small">
            {t("rooms-new")}
          </Button>
        ) : null}
      </Box>
      {rooms === null ? (
        <Typography variant="body2" className="text-text-secondary">
          {t("rooms-load-error")}
        </Typography>
      ) : rooms.list.length === 0 ? (
        <Typography variant="body2" className="text-text-secondary">
          {t("rooms-empty-title")}
        </Typography>
      ) : (
        <List disablePadding className="flex flex-col gap-0.5">
          {rooms.list.map((room) => {
            const open = ready.room?.id === room.id;
            return (
              <ListItem key={room.id} disablePadding>
                <ListItemButton
                  href={roomHref(room.id, place)}
                  LinkComponent={Link}
                  selected={open}
                  aria-current={open ? "true" : undefined}
                  className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px]"
                >
                  <span className="min-w-0 truncate">{t("inbox-room-name", { name: room.name })}</span>
                  {room.unread > 0 ? (
                    <span
                      className="bg-primary flex-none rounded-lg px-1.5 text-xs leading-5 font-bold text-white"
                      aria-label={t("inbox-room-unread", { count: room.unread })}
                    >
                      {room.unread}
                    </span>
                  ) : null}
                </ListItemButton>
              </ListItem>
            );
          })}
        </List>
      )}
    </Box>
  );
}
