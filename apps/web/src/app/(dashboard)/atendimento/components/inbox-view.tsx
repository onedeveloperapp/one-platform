"use client";

import ContactColumn from "./contact-card";
import ConversationList from "./conversation-list";
import QuickRepliesPanel from "./quick-replies-panel";
import RoomThread from "./room-thread";
import SimulatorCard from "./simulator-card";
import Thread from "./thread";
import { useAttention } from "./use-attention";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert, Box, Button } from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import InfoHint from "@/components/product/info-hint";
import ModuleScope from "@/components/product/module-scope";
import PageHeader from "@/components/product/page-header";
import QuickActions, { type QuickAction } from "@/components/product/quick-actions";
import { useLiveRead } from "@/components/product/use-live-read";
import TaskPanel from "@/components/tasks/task-panel";
import IllustrationEmail from "@/icons/illustrations/illustration-email";
import IllustrationPhone from "@/icons/illustrations/illustration-phone";
import IllustrationSupport from "@/icons/illustrations/illustration-support";
import NiFlash from "@/icons/nexture/ni-flash";
import NiRobot from "@/icons/nexture/ni-robot";
import NiSendUpRight from "@/icons/nexture/ni-send-up-right";
import NiSoundOff from "@/icons/nexture/ni-sound-off";
import NiSoundOn from "@/icons/nexture/ni-sound-on";
import NiUsers from "@/icons/nexture/ni-users";
import { isManager } from "@/lib/firm/roles";
import { bellCopyFor } from "@/lib/messages/bell-copy";
import { scopeCrumbs } from "@/lib/modules/offer";
import { cn } from "@/lib/utils";
import { attentionNews, type AttentionSnapshot, attentionSnapshot } from "@/lib/whatsapp/attention";
import type { InboxState } from "@/lib/whatsapp/conversations";
import { inboxHref, type InboxPlace } from "@/lib/whatsapp/inbox-list";
import { readInboxPulse } from "@/lib/whatsapp/pulse-read";

/** While the tab is hidden and the browser's notices come from the screen alone, it still asks this often. */
const HIDDEN_CHECK_MS = 30_000;
/** What the person did to a conversation is not news to them for this long. */
const ACTED_MS = 60_000;
/** The most browser notices one reading of the screen shows. */
const NOTICES_AT_ONCE = 3;

/** Why the panel did not open, said where the person tried (`?painel=`). */
const PANEL_ERRORS: Record<string, string> = {
  email_is_admin: "inbox-panel-error-email",
  support_session: "inbox-panel-error-support",
  busy: "inbox-panel-error-busy",
  not_configured: "inbox-panel-error-off",
};

/**
 * /atendimento: ONE's own attendance screen (M7 of the plan, item A, round 1; the canvas the owner approved on
 * 2026-12-03). Somebody of the firm comes here to answer who wrote to it before the 24 hours run out, and to take what
 * ONE could not finish alone. Success is nobody left waiting. So it is the list of who wrote, the one conversation
 * being answered and who that person is to the firm, side by side, following the database by itself (`useLiveRead`
 * over `firm_inbox_pulse`), with a sound while the screen is in front of the person and the browser's notice when it
 * is not, for what is theirs.
 */
export default function InboxView({ state }: { state: InboxState }) {
  const t = useTranslations("product");
  const router = useRouter();
  const ready = state.kind === "ready" ? state : null;
  const [simulating, setSimulating] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [taskPanel, setTaskPanel] = useState<{ taskId: string | null } | null>(null);
  const attention = useAttention(ready?.push.publicKey ?? null);

  const refresh = useCallback(() => router.refresh(), [router]);
  const firmId = ready?.firm.id ?? null;
  const selectedId = ready?.selected?.conversation.id ?? null;
  const read = useCallback(
    () => (firmId ? readInboxPulse(firmId, selectedId) : Promise.resolve(null)),
    [firmId, selectedId],
  );
  // A conversation is a chat: the screen asks its mark every two seconds while it is in front of the person.
  const { acted: liveActed, checkNow } = useLiveRead({
    stamp: ready?.pulse ?? null,
    read,
    busy: true,
    onChange: refresh,
  });

  // The conversations the person acted on a moment ago: what follows is their own doing, never news to them.
  const actedOn = useRef(new Map<string, number>());
  const onActed = useCallback(
    (conversationId: string) => {
      actedOn.current.set(conversationId, Date.now());
      liveActed();
    },
    [liveActed],
  );

  // What is new for the person between two readings: a sound while the screen is in front of them, the browser's
  // notice when it is not (where the device takes none from the server, which says it under the same tag).
  const lastReading = useRef<AttentionSnapshot | null>(null);
  const placeKey = ready
    ? [
        ready.view,
        ready.sort,
        ready.scope.current?.key ?? "",
        ready.filters.person ?? "",
        ready.filters.area ?? "",
      ].join("|")
    : "";
  const conversations = ready?.conversations ?? null;
  const roomList = ready?.rooms?.list ?? null;
  const meId = ready?.me.id ?? null;
  const { ping, notify } = attention;
  useEffect(() => {
    if (!conversations || !meId) return;
    const after = attentionSnapshot(placeKey, conversations, roomList);
    const now = Date.now();
    for (const [id, at] of actedOn.current) if (now - at > ACTED_MS) actedOn.current.delete(id);
    const news = attentionNews({
      before: lastReading.current,
      after,
      me: meId,
      conversations,
      rooms: roomList,
      actedOn: new Set(actedOn.current.keys()),
    });
    lastReading.current = after;
    if (news.length === 0) return;
    if (document.visibilityState === "visible" && document.hasFocus()) {
      ping();
      return;
    }
    const copy = bellCopyFor("pt-BR");
    for (const item of news.slice(0, NOTICES_AT_ONCE)) {
      const text =
        item.kind === "message"
          ? copy.conversationMessage(item.name, item.preview)
          : item.kind === "passed"
            ? copy.conversationYours(item.name)
            : item.kind === "called"
              ? copy.personCalled(item.name, item.reason)
              : copy.roomMessage(item.name);
      const where =
        item.kind === "room"
          ? { href: `/atendimento?sala=${item.roomId}`, tag: `sala-${item.roomId}` }
          : { href: `/atendimento?c=${item.conversationId}`, tag: `conversa-${item.conversationId}` };
      void notify({ ...text, ...where });
    }
  }, [conversations, roomList, placeKey, meId, ping, notify]);

  // A hidden tab asks nothing by itself (`useLiveRead`): where the screen alone gives this device its notices, it still
  // asks now and then, so a client's message is heard with the tab in the background.
  const hiddenWatch =
    Boolean(ready) && attention.setting === "on" && attention.permission === "granted" && !attention.pushOn;
  useEffect(() => {
    if (!hiddenWatch) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "hidden") checkNow();
    }, HIDDEN_CHECK_MS);
    return () => window.clearInterval(timer);
  }, [hiddenWatch, checkNow]);

  const manager = ready ? isManager(ready.me.role) : false;
  const selected = ready?.selected ?? null;
  const room = ready?.room ?? null;
  const showSimulator = Boolean(ready?.simulatorNumberId) && !ready?.supportVisit;
  const place: InboxPlace | null = ready
    ? {
        view: ready.view,
        sort: ready.sort,
        module: ready.scope.current?.key ?? null,
        person: ready.filters.person,
        area: ready.filters.area,
      }
    : null;

  const more: QuickAction[] = ready
    ? [
        {
          key: "attendant",
          label: t("inbox-attendant-open"),
          icon: <NiRobot size="small" />,
          onClick: () => router.push("/atendimento/atendente"),
        },
        {
          key: "quick",
          label: t("inbox-quick-title"),
          icon: <NiFlash size="small" />,
          onClick: () => setQuickOpen(true),
        },
        {
          key: "rooms",
          label: t("inbox-rooms-manage"),
          icon: <NiUsers size="small" />,
          onClick: () => router.push("/atendimento/salas"),
        },
        ...(ready.panel.available
          ? [
              {
                key: "panel",
                label: t("inbox-panel-open"),
                icon: <NiSendUpRight size="small" />,
                onClick: () => window.open("/atendimento/painel", "_blank", "noopener"),
              },
            ]
          : []),
      ]
    : [];

  return (
    <Box className="flex flex-col gap-6">
      <PageHeader
        title={t("inbox-title")}
        crumbs={scopeCrumbs(t("inbox-home"), t("inbox-title"), ready?.scope.current ?? null)}
        description={ready ? t("inbox-description", { firm: ready.firm.name }) : undefined}
        detail={
          ready && ready.whatsapp !== "none" ? (
            <Box component="span" className="flex items-center gap-2">
              <Box
                component="span"
                aria-hidden
                className={cn(
                  "h-2 w-2 flex-none rounded-full",
                  ready.whatsapp === "active" ? "bg-success" : "bg-accent-3",
                )}
              />
              {ready.whatsapp === "active" ? t("inbox-connected") : t("inbox-disconnected-short")}
            </Box>
          ) : undefined
        }
        action={
          ready ? (
            <Box className="flex flex-wrap items-center gap-2">
              <NoticesButton attention={attention} />
              <QuickActions label={t("inbox-more")} actions={more} />
            </Box>
          ) : undefined
        }
      />
      {ready?.panel.error ? (
        <Alert severity="warning" className="neutral bg-background-paper/60!">
          {t(PANEL_ERRORS[ready.panel.error] ?? "inbox-panel-error")}
        </Alert>
      ) : null}
      {ready ? (
        <ModuleScope path="/atendimento" modules={ready.scope.modules} current={ready.scope.current?.key ?? null} />
      ) : null}

      {state.kind === "unavailable" ? (
        <Alert severity="info" className="neutral bg-background-paper/60!">
          {t("settings-unavailable")}
        </Alert>
      ) : null}

      {state.kind === "error" ? (
        <Alert
          severity="error"
          className="neutral bg-background-paper/60!"
          action={
            <Button color="inherit" size="small" onClick={refresh}>
              {t("inbox-retry")}
            </Button>
          }
        >
          {t("inbox-load-error")}
        </Alert>
      ) : null}

      {state.kind === "no-firm" ? (
        <EmptyState
          icon={<NiUsers size="large" />}
          title={t("inbox-no-firm-title")}
          description={t("inbox-no-firm-body")}
          action={{ label: t("inbox-no-firm-action"), href: "/admin" }}
        />
      ) : null}

      {ready && ready.whatsapp === "none" ? (
        <EmptyState
          illustration={<IllustrationPhone />}
          title={t("inbox-none-title")}
          description={manager ? t("inbox-none-body-manager") : t("inbox-none-body-member")}
          action={manager ? { label: t("inbox-none-action"), href: "/settings/connections" } : undefined}
        />
      ) : null}

      {ready && place && ready.whatsapp !== "none" ? (
        <>
          {ready.whatsapp === "disconnected" ? (
            <Alert
              severity="warning"
              className="neutral bg-background-paper/60!"
              action={
                manager ? (
                  <Button color="inherit" size="small" href="/settings/connections" LinkComponent={Link}>
                    {t("inbox-disconnected-action")}
                  </Button>
                ) : undefined
              }
            >
              {t("inbox-disconnected")}
            </Alert>
          ) : null}

          {ready.counts.todas === 0 && !selected && !room && !ready.filters.person && !ready.filters.area ? (
            <EmptyState
              illustration={<IllustrationSupport />}
              title={t("inbox-empty-title")}
              description={t("inbox-empty-body")}
              action={
                showSimulator && !simulating
                  ? { label: t("inbox-empty-simulate"), onClick: () => setSimulating(true) }
                  : undefined
              }
            />
          ) : (
            <Box className="flex flex-wrap items-start gap-5">
              <Box
                className={cn(
                  "min-w-0 flex-[1_1_300px] lg:max-w-[360px]",
                  selected || room ? "hidden lg:block" : "block",
                )}
              >
                <ConversationList ready={ready} />
              </Box>
              <Box className={cn("min-w-0 flex-[999_1_420px]", selected || room ? "block" : "hidden lg:block")}>
                {selected ? (
                  <Thread
                    key={selected.conversation.id}
                    ready={ready}
                    selected={selected}
                    manager={manager}
                    backHref={inboxHref(place)}
                    onChanged={refresh}
                    onActed={onActed}
                    onTask={(taskId) => setTaskPanel({ taskId })}
                    onManageQuickReplies={() => setQuickOpen(true)}
                  />
                ) : room ? (
                  <RoomThread
                    key={room.id}
                    room={room}
                    unread={ready.rooms?.list.find((item) => item.id === room.id)?.unread ?? 0}
                    supportVisit={ready.supportVisit}
                    backHref={inboxHref(place)}
                    manages={ready.rooms?.manages ?? false}
                    onChanged={refresh}
                  />
                ) : (
                  <EmptyState
                    illustration={<IllustrationEmail />}
                    title={t("inbox-choose-title")}
                    description={t("inbox-choose-body")}
                  />
                )}
              </Box>
              {selected ? (
                <Box className="min-w-0 flex-[1_1_260px] xl:max-w-[320px]">
                  <ContactColumn
                    conversation={selected.conversation}
                    contact={selected.contact}
                    tasks={selected.tasks?.open ?? null}
                    writable={!ready.supportVisit}
                    onTask={(taskId) => setTaskPanel({ taskId })}
                    meetings={selected.meetings}
                    lawyers={ready.team
                      .filter((person) => person.firmFunction === "socio" || person.firmFunction === "advogado")
                      .map((person) => ({ id: person.id, name: person.name }))}
                    onChanged={refresh}
                  />
                </Box>
              ) : null}
            </Box>
          )}

          {showSimulator && ready.simulatorNumberId && (simulating || ready.counts.todas > 0 || selected) ? (
            <SimulatorCard
              numberId={ready.simulatorNumberId}
              conversation={selected?.conversation.simulated ? selected.conversation : null}
              onDelivered={refresh}
            />
          ) : null}

          <QuickRepliesPanel
            open={quickOpen}
            replies={ready.quickReplies}
            writable={!ready.supportVisit}
            onClose={() => setQuickOpen(false)}
            onChanged={refresh}
          />

          {selected?.tasks ? (
            <TaskPanel
              open={taskPanel !== null}
              taskId={taskPanel?.taskId ?? null}
              create={{
                origin: "conversation",
                conversationId: selected.conversation.id,
                label: t("inbox-task-of-conversation", { name: selected.conversation.name }),
              }}
              people={ready.team.map((person) => ({ id: person.id, name: person.name }))}
              columns={selected.tasks.columns}
              me={ready.me.id}
              writable={!ready.supportVisit}
              onClose={() => setTaskPanel(null)}
              onChanged={() => refresh()}
            />
          ) : null}
        </>
      ) : null}
    </Box>
  );
}

/**
 * "Som e aviso" (the canvas the owner approved on 2026-12-03): kept on this device. On, a short sound while the screen
 * is in front of the person and the browser's notice when it is not; a browser that blocked the notices is said so.
 */
function NoticesButton({ attention }: { attention: ReturnType<typeof useAttention> }) {
  const t = useTranslations("product");
  const on = attention.setting === "on";
  const blocked = on && attention.permission === "denied";
  return (
    <Box className="flex items-center gap-1">
      <Button
        variant="outlined"
        color="grey"
        startIcon={on ? <NiSoundOn size="small" /> : <NiSoundOff size="small" />}
        aria-pressed={on}
        disabled={attention.busy}
        onClick={() => void (on ? attention.turnOff() : attention.turnOn())}
      >
        {on
          ? blocked || attention.permission === "unsupported"
            ? t("inbox-notices-sound")
            : t("inbox-notices-on")
          : t("inbox-notices-off")}
      </Button>
      <InfoHint label={blocked ? t("inbox-notices-blocked") : t("inbox-notices-hint")} />
    </Box>
  );
}
