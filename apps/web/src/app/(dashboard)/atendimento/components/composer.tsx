"use client";

import TokenMenu, { mentionsIn, type TokenOption, useTokenMenu } from "./token-menu";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";

import {
  Alert,
  Box,
  Button,
  ButtonGroup,
  Dialog,
  DialogActions,
  DialogContent,
  FormControl,
  FormHelperText,
  FormLabel,
  IconButton,
  Input,
  ListSubheader,
  Menu,
  MenuItem,
  Select,
  Tab,
  Tabs,
  Tooltip,
  Typography,
} from "@mui/material";

import DialogHeader from "@/components/product/dialog-header";
import InfoHint from "@/components/product/info-hint";
import NiClock from "@/icons/nexture/ni-clock";
import NiFlash from "@/icons/nexture/ni-flash";
import NiPaperclip from "@/icons/nexture/ni-paperclip";
import NiSendRight from "@/icons/nexture/ni-send-right";
import NiSparkle from "@/icons/nexture/ni-sparkle";
import { mimeOf, uploadToSignedUrl } from "@/lib/files/browser-upload";
import { discardConversationUpload, sendFile, sendMessage, startConversationUpload } from "@/lib/whatsapp/actions";
import { addConversationNote, scheduleMessage, suggestReply } from "@/lib/whatsapp/attendance-actions";
import {
  type ComposerMode,
  type ConversationSummary,
  type QuickReply,
  replaceToken,
  sendErrorKey,
  type TeamPerson,
  type TemplateOption,
  tokenBeforeCaret,
} from "@/lib/whatsapp/conversations";
import { checkMessage, type MessageFinding, renderTemplate } from "@flyee/whatsapp/rules";

/** The longest text the vendor carries in one message. */
const MAX_TEXT = 4096;
/** The longest caption the vendor carries with a file. */
const MAX_CAPTION = 1024;
/** The longest note of the team (`add_conversation_note`). */
const MAX_NOTE = 2000;
/** "Hoje, 18:00" is offered while there is time before it. */
const LATER_MARGIN_MS = 10 * 60_000;
/** The furthest a text may be left for (`schedule_wa_message`). */
const LATER_MAX_DAYS = 30;

/** What each finding of the rule of advertising asks the person to look at. */
const FLAG_KEY: Record<MessageFinding, string> = {
  promises_result: "inbox-flagged-promises_result",
  speaks_of_price: "inbox-flagged-speaks_of_price",
  presses: "inbox-flagged-presses",
};

/** A day and an hour on the reader's clock, as the composer says it. */
const timeWords = (at: Date) => at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dayTimeWords = (at: Date) =>
  at.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
/** A moment as a `datetime-local` field takes it, on the reader's clock. */
const localField = (at: Date) => {
  const shifted = new Date(at.getTime() - at.getTimezoneOffset() * 60_000);
  return shifted.toISOString().slice(0, 16);
};
/** Words compared with no accents and no case: "jose" finds "José". */
const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

type Outcome =
  | { kind: "queued" | "not_sent" | "unconfirmed" }
  | { kind: "scheduled"; when: string; windowCloses: boolean }
  | { kind: "noted" };

/**
 * What is written in a conversation (the canvas the owner approved on 2026-12-03): the answer to the client, or a note
 * only the team reads. The answer offers only what the database will accept right now (free text, or a file with its
 * caption, while the 24 hours are open; an approved template when they are not; nothing when the number is off, when
 * the person asked to stop, or in a support visit), each said with why. A slash calls the firm's quick replies, an at
 * calls a colleague into a note; "Sugerir" has ONE write the answer for the person to read and send; "Enviar depois"
 * leaves the text to go at a day and an hour.
 */
export default function Composer({
  mode,
  conversation,
  templates,
  firmName,
  manager,
  me,
  team,
  quickReplies,
  onSent,
  onActed,
  onManageQuickReplies,
}: {
  mode: ComposerMode;
  conversation: ConversationSummary;
  templates: TemplateOption[];
  firmName: string;
  manager: boolean;
  me: string;
  team: TeamPerson[];
  quickReplies: QuickReply[];
  /** Something was written: the screen reads itself again. */
  onSent: () => void;
  /** The person is about to write here: what follows is their own doing, not news to them. */
  onActed: () => void;
  onManageQuickReplies: () => void;
}) {
  const t = useTranslations("product");
  const [tab, setTab] = useState<"reply" | "note">("reply");
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  if (mode === "read_only") {
    return (
      <Alert severity="info" className="neutral bg-background-paper/60!">
        {t("inbox-composer-read-only")}
      </Alert>
    );
  }

  return (
    <Box className="flex flex-col gap-3">
      <Tabs
        value={tab}
        onChange={(_, value: "reply" | "note") => {
          setTab(value);
          setOutcome(null);
        }}
        aria-label={t("inbox-compose-label")}
        className="border-grey-100 min-h-0 border-b"
      >
        <Tab value="reply" label={t("inbox-compose-reply")} className="min-h-10 py-2" />
        <Tab value="note" label={t("inbox-compose-note")} className="min-h-10 py-2" />
      </Tabs>
      <OutcomeLines outcome={outcome} onClose={() => setOutcome(null)} />
      {tab === "note" ? (
        <NoteForm
          conversation={conversation}
          me={me}
          team={team}
          onSaved={() => {
            setOutcome({ kind: "noted" });
            onSent();
          }}
        />
      ) : mode === "disconnected" ? (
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
          {t("inbox-composer-disconnected")}
        </Alert>
      ) : mode === "opted_out" ? (
        <Alert severity="info" className="neutral bg-background-paper/60!">
          {t("inbox-composer-opted-out")}
        </Alert>
      ) : mode === "template" ? (
        <TemplateForm
          conversation={conversation}
          templates={templates}
          onActed={onActed}
          onOutcome={setOutcome}
          onSent={onSent}
        />
      ) : (
        <ReplyForm
          conversation={conversation}
          firmName={firmName}
          me={me}
          quickReplies={quickReplies}
          onActed={onActed}
          onOutcome={setOutcome}
          onSent={onSent}
          onManageQuickReplies={onManageQuickReplies}
        />
      )}
    </Box>
  );
}

/** What came of the last thing written, said where the person wrote it. */
function OutcomeLines({ outcome, onClose }: { outcome: Outcome | null; onClose: () => void }) {
  const t = useTranslations("product");
  if (!outcome) return null;
  if (outcome.kind === "noted") {
    return (
      <Alert severity="success" role="status" className="neutral bg-background-paper/60!" onClose={onClose}>
        {t("inbox-note-saved")}
      </Alert>
    );
  }
  if (outcome.kind === "scheduled") {
    return (
      <Alert severity="success" role="status" className="neutral bg-background-paper/60!" onClose={onClose}>
        {t("inbox-later-done", { when: outcome.when })}
        {outcome.windowCloses ? " " : null}
        {outcome.windowCloses ? t("inbox-later-window-warning") : null}
      </Alert>
    );
  }
  const words =
    outcome.kind === "queued"
      ? "inbox-sent-queued"
      : outcome.kind === "not_sent"
        ? "inbox-not-sent"
        : "inbox-unconfirmed";
  return (
    <Alert
      severity={outcome.kind === "queued" ? "info" : "warning"}
      role="status"
      className="neutral bg-background-paper/60!"
      onClose={onClose}
    >
      {/* Not "it did not go out" for an unconfirmed one: nobody can tell, and sending it again may deliver it twice. */}
      {t(words)}
    </Alert>
  );
}

// ---------- The answer, while the 24 hours are open ----------

function ReplyForm({
  conversation,
  firmName,
  me,
  quickReplies,
  onActed,
  onOutcome,
  onSent,
  onManageQuickReplies,
}: {
  conversation: ConversationSummary;
  firmName: string;
  me: string;
  quickReplies: QuickReply[];
  onActed: () => void;
  onOutcome: (outcome: Outcome | null) => void;
  onSent: () => void;
  onManageQuickReplies: () => void;
}) {
  const t = useTranslations("product");
  const field = useRef<HTMLTextAreaElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  // What the rule of advertising flagged in the text about to go (`publicidade-v1`), shown before it goes, and what
  // was about to be done with it: sent now, or left for a moment.
  const [flagged, setFlagged] = useState<{ findings: MessageFinding[]; later: Date | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  // A file chosen and already in the firm's storage, waiting to go with the text as its caption.
  const [attached, setAttached] = useState<{ fileId: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  // ONE's suggestion in the field, and what was there before it, given back by "Descartar".
  const [suggestion, setSuggestion] = useState<{ before: string } | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestFailed, setSuggestFailed] = useState(false);
  const [laterAnchor, setLaterAnchor] = useState<HTMLElement | null>(null);
  const [picking, setPicking] = useState<string | null>(null);

  // "/" calls the firm's quick replies, matched by their word.
  const typed = focused && !attached ? tokenBeforeCaret(text, caret, "/") : null;
  const replyOptions: TokenOption[] =
    typed === null
      ? []
      : quickReplies
          .filter((reply) => reply.shortcut.includes(plain(typed)))
          .slice(0, 8)
          .map((reply) => ({ key: reply.id, label: `/${reply.shortcut}`, detail: reply.body }));
  const menu = useTokenMenu(replyOptions, typed !== null);
  const menuOpen = typed !== null;

  const setField = (next: string, at?: number) => {
    setText(next);
    setErrorCode(null);
    setFlagged(null);
    if (at !== undefined) {
      setCaret(at);
      window.requestAnimationFrame(() => {
        field.current?.focus();
        field.current?.setSelectionRange(at, at);
      });
    }
  };

  const pickReply = (option: TokenOption) => {
    const reply = quickReplies.find((item) => item.id === option.key);
    if (!reply) return;
    const next = replaceToken(text, caret, "/", reply.body);
    setField(next.text, next.caret);
  };

  /** The quick replies' button: a slash where the cursor is, which opens their menu. */
  const callReplies = () => {
    const at = field.current?.selectionStart ?? text.length;
    const before = text.slice(0, at);
    const slash = before === "" || /\s$/.test(before) ? "/" : " /";
    setField(`${before}${slash}${text.slice(at)}`, at + slash.length);
  };

  // What the button allows is what Enter allows: nothing while a file is on its way, a caption within its limit.
  const captionTooLong = attached !== null && text.length > MAX_CAPTION;
  const canSend = !busy && !uploading && (attached ? !captionTooLong : text.trim() !== "");

  const finish = (result: { ok: boolean; code: string }, wasFile: boolean) => {
    // Sent or refused, the file no longer waits here: one the database refused was taken back by the server.
    if (wasFile) setAttached(null);
    if (!result.ok && result.code !== "not_sent" && result.code !== "unconfirmed") {
      // Refused before it was written: the text stays, with the reason beside it.
      setErrorCode(result.code);
      return;
    }
    setText("");
    setSuggestion(null);
    if (result.code === "queued" || result.code === "not_sent" || result.code === "unconfirmed") {
      onOutcome({ kind: result.code });
    }
    onSent();
  };

  const sendNow = async (findings: MessageFinding[]) => {
    setBusy(true);
    setErrorCode(null);
    onOutcome(null);
    onActed();
    const wasFile = attached !== null;
    const result = attached
      ? await sendFile({ conversationId: conversation.id, fileId: attached.fileId, caption: text }).catch(() => ({
          ok: false,
          code: "failed",
        }))
      : await sendMessage({ conversationId: conversation.id, kind: "text", body: text, flagged: findings }).catch(
          () => ({
            ok: false,
            code: "failed",
          }),
        );
    setBusy(false);
    finish(result, wasFile);
  };

  const sendLater = async (at: Date, findings: MessageFinding[]) => {
    setBusy(true);
    setErrorCode(null);
    onOutcome(null);
    onActed();
    const result = await scheduleMessage({
      conversationId: conversation.id,
      body: text,
      sendAt: at.toISOString(),
      flagged: findings,
    }).catch(() => ({ ok: false, code: "failed" }) as { ok: boolean; code: string; windowClosesAt?: string | null });
    setBusy(false);
    if (!result.ok) {
      setErrorCode(result.code);
      return;
    }
    setText("");
    setSuggestion(null);
    const closes = result.windowClosesAt ? Date.parse(result.windowClosesAt) : Number.NaN;
    onOutcome({
      kind: "scheduled",
      when: dayTimeWords(at),
      windowCloses: Number.isFinite(closes) && closes < at.getTime(),
    });
    onSent();
  };

  /** Sends now, or leaves for later; a text the rule of advertising flags is shown first, and goes on a second press. */
  const go = (later: Date | null) => {
    if (later ? text.trim() === "" || busy : !canSend) return;
    if (attached && !later) {
      void sendNow([]);
      return;
    }
    const findings = checkMessage(text);
    if (findings.length > 0 && flagged === null) {
      setFlagged({ findings, later });
      return;
    }
    setFlagged(null);
    if (later) void sendLater(later, findings);
    else void sendNow(findings);
  };

  const attach = async (file: File) => {
    setUploading(true);
    setErrorCode(null);
    onOutcome(null);
    try {
      const mime = mimeOf(file);
      const started = await startConversationUpload({ name: file.name, mime, bytes: file.size });
      if (!started.ok) {
        setErrorCode(started.code);
        return;
      }
      const uploaded = await uploadToSignedUrl({
        storagePath: started.storagePath,
        uploadToken: started.uploadToken,
        file,
        contentType: mime,
      });
      if (!uploaded) {
        await discardConversationUpload(started.fileId);
        setErrorCode("not_uploaded");
        return;
      }
      setAttached({ fileId: started.fileId, name: file.name });
    } catch {
      // A request that failed on the way (the network, the server): the button comes back.
      setErrorCode("not_uploaded");
    } finally {
      setUploading(false);
    }
  };

  const detach = () => {
    if (!attached) return;
    void discardConversationUpload(attached.fileId);
    setAttached(null);
    setErrorCode(null);
  };

  const suggest = async () => {
    if (suggesting) return;
    setSuggesting(true);
    setSuggestFailed(false);
    const answer = await suggestReply(conversation.id).catch(() => ({ ok: false as const, code: "failed" }));
    setSuggesting(false);
    if (!answer.ok) {
      setSuggestFailed(true);
      return;
    }
    setSuggestion((current) => current ?? { before: text });
    setField(answer.text, answer.text.length);
  };

  const discardSuggestion = () => {
    if (!suggestion) return;
    setField(suggestion.before, suggestion.before.length);
    setSuggestion(null);
  };

  // "Hoje, 18:00" while there is time before it, then "Amanhã, 09:00", then a day and an hour of the person's.
  const now = new Date();
  const todayAt = new Date(now);
  todayAt.setHours(18, 0, 0, 0);
  const tomorrowAt = new Date(now);
  tomorrowAt.setDate(tomorrowAt.getDate() + 1);
  tomorrowAt.setHours(9, 0, 0, 0);

  const holderLine =
    conversation.agent === "one"
      ? t("inbox-one-answers-hint")
      : conversation.holderId && conversation.holderId !== me && conversation.holderName
        ? t("inbox-held-by-hint", { name: conversation.holderName })
        : null;

  return (
    <Box className="flex flex-col gap-3">
      {holderLine ? (
        <Typography variant="body2" className="text-text-secondary">
          {holderLine}
        </Typography>
      ) : null}

      {flagged ? (
        <Alert
          severity="warning"
          className="neutral bg-background-paper/60!"
          action={
            <Button color="grey" size="small" disabled={busy} onClick={() => go(flagged.later)}>
              {flagged.later ? t("inbox-flagged-later") : t("inbox-flagged-send")}
            </Button>
          }
          onClose={() => setFlagged(null)}
        >
          {t("inbox-flagged", { count: flagged.findings.length })}{" "}
          {flagged.findings.map((code) => t(FLAG_KEY[code])).join(" ")}
        </Alert>
      ) : null}

      {suggestion ? (
        <Box className="bg-primary-light/10 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2">
          <NiSparkle size="small" className="text-primary flex-none" />
          <Typography variant="body2" className="text-text-primary min-w-0 flex-1">
            {t("inbox-suggest-line")}
          </Typography>
          <InfoHint label={t("inbox-suggest-rule")} />
          <Button size="small" variant="text" color="grey" disabled={suggesting || busy} onClick={() => void suggest()}>
            {suggesting ? t("inbox-suggest-busy") : t("inbox-suggest-again")}
          </Button>
          <Button size="small" variant="text" color="grey" disabled={suggesting || busy} onClick={discardSuggestion}>
            {t("inbox-suggest-discard")}
          </Button>
        </Box>
      ) : null}
      {suggestFailed ? (
        <Alert severity="error" className="neutral bg-background-paper/60!" onClose={() => setSuggestFailed(false)}>
          {t("inbox-suggest-error")}
        </Alert>
      ) : null}

      {attached ? (
        <Box className="border-grey-100 flex flex-row flex-wrap items-center gap-2 rounded-2xl border px-3 py-2">
          <NiPaperclip size="medium" className="text-text-secondary flex-none" />
          <Typography variant="body1" className="min-w-0 flex-1 break-all">
            {attached.name}
          </Typography>
          <Button variant="text" color="grey" size="small" onClick={detach} disabled={busy}>
            {t("inbox-file-remove")}
          </Button>
        </Box>
      ) : null}

      <Box className="relative">
        {menuOpen ? (
          <TokenMenu
            id="inbox-quick-menu"
            label={t("inbox-quick-menu")}
            options={replyOptions}
            active={menu.active}
            onPick={pickReply}
            empty={quickReplies.length === 0 ? t("inbox-quick-menu-none") : t("inbox-quick-menu-nothing")}
            foot={
              <Button
                variant="text"
                size="small"
                onMouseDown={(event) => event.preventDefault()}
                onClick={onManageQuickReplies}
                className="px-0"
              >
                {t("inbox-quick-manage")}
              </Button>
            }
          />
        ) : null}
        <FormControl fullWidth className="outlined" variant="standard" error={Boolean(errorCode) || captionTooLong}>
          <FormLabel component="label" htmlFor="inbox-composer">
            {attached ? t("inbox-file-caption") : t("inbox-composer-label", { firm: firmName })}
          </FormLabel>
          <Input
            id="inbox-composer"
            inputRef={field}
            multiline
            minRows={2}
            maxRows={8}
            value={text}
            placeholder={t("inbox-composer-placeholder")}
            onChange={(event) => {
              setField(event.target.value);
              setCaret((event.target as HTMLTextAreaElement).selectionStart ?? event.target.value.length);
            }}
            onKeyDown={(event) => {
              if (menu.onKey(event, pickReply, () => setFocused(false))) return;
              // Enter sends; with Shift it breaks the line. While a word is being composed (an accent, an input
              // method) it does neither.
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                go(null);
              }
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={busy}
            inputProps={{
              maxLength: attached ? MAX_CAPTION : MAX_TEXT,
              onSelect: (event: React.SyntheticEvent<HTMLTextAreaElement>) =>
                setCaret(event.currentTarget.selectionStart ?? 0),
              "aria-autocomplete": "list",
              "aria-controls": menu.shown ? "inbox-quick-menu" : undefined,
              "aria-activedescendant": menu.shown ? `inbox-quick-menu-${menu.active}` : undefined,
            }}
            aria-describedby="inbox-composer-help"
          />
          <FormHelperText id="inbox-composer-help">
            {errorCode
              ? t(sendErrorKey(errorCode))
              : captionTooLong
                ? t(sendErrorKey("too_long"))
                : attached
                  ? t("inbox-file-caption-help")
                  : t("inbox-composer-help")}
          </FormHelperText>
        </FormControl>
      </Box>

      <input
        ref={picker}
        type="file"
        hidden
        accept="application/pdf,image/jpeg,image/png"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void attach(file);
        }}
      />

      <Box className="flex flex-row flex-wrap items-center gap-2">
        {attached ? null : (
          <Tooltip title={uploading ? t("inbox-file-uploading") : t("inbox-file-attach")}>
            <span>
              <IconButton
                color="grey"
                aria-label={uploading ? t("inbox-file-uploading") : t("inbox-file-attach")}
                onClick={() => picker.current?.click()}
                disabled={busy || uploading}
              >
                <NiPaperclip size="medium" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        {attached ? null : (
          <Tooltip title={t("inbox-quick-button")}>
            <span>
              <IconButton color="grey" aria-label={t("inbox-quick-button")} onClick={callReplies} disabled={busy}>
                <NiFlash size="medium" />
              </IconButton>
            </span>
          </Tooltip>
        )}
        {attached ? null : (
          <Button
            variant="outlined"
            color="grey"
            size="small"
            startIcon={<NiSparkle size="small" />}
            onClick={() => void suggest()}
            disabled={busy || suggesting}
          >
            {suggesting ? t("inbox-suggest-busy") : t("inbox-suggest")}
          </Button>
        )}
        <ButtonGroup variant="contained" className="ml-auto" aria-label={t("inbox-send-group")}>
          <Button startIcon={<NiSendRight size="medium" />} onClick={() => go(null)} disabled={!canSend}>
            {busy ? t("inbox-sending") : attached ? t("inbox-file-send") : t("inbox-send")}
          </Button>
          {attached ? null : (
            <Button
              size="small"
              aria-label={t("inbox-later")}
              aria-haspopup="menu"
              aria-expanded={laterAnchor ? "true" : undefined}
              disabled={busy || text.trim() === ""}
              onClick={(event) => setLaterAnchor(event.currentTarget)}
              className="px-2"
            >
              <NiClock size="small" />
            </Button>
          )}
        </ButtonGroup>
      </Box>

      <Menu
        anchorEl={laterAnchor}
        open={Boolean(laterAnchor)}
        onClose={() => setLaterAnchor(null)}
        anchorOrigin={{ vertical: "top", horizontal: "right" }}
        transformOrigin={{ vertical: "bottom", horizontal: "right" }}
        slotProps={{ paper: { className: "max-w-80" } }}
      >
        <ListSubheader>{t("inbox-later")}</ListSubheader>
        {todayAt.getTime() - now.getTime() > LATER_MARGIN_MS ? (
          <MenuItem
            onClick={() => {
              setLaterAnchor(null);
              go(todayAt);
            }}
          >
            {t("inbox-later-today", { time: timeWords(todayAt) })}
          </MenuItem>
        ) : null}
        <MenuItem
          onClick={() => {
            setLaterAnchor(null);
            go(tomorrowAt);
          }}
        >
          {t("inbox-later-tomorrow", { time: timeWords(tomorrowAt) })}
        </MenuItem>
        <MenuItem
          onClick={() => {
            setLaterAnchor(null);
            setPicking(localField(new Date(now.getTime() + 60 * 60_000)));
          }}
        >
          {t("inbox-later-pick")}
        </MenuItem>
        <Typography variant="caption" component="p" className="text-text-secondary mb-0 px-4 pt-2 pb-1">
          {t("inbox-later-note")}
        </Typography>
      </Menu>

      <Dialog
        open={picking !== null}
        onClose={() => setPicking(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="inbox-later-title"
      >
        <DialogHeader
          id="inbox-later-title"
          title={t("inbox-later-pick")}
          onClose={() => setPicking(null)}
          closeLabel={t("inbox-later-cancel")}
        />
        <DialogContent>
          <FormControl fullWidth className="outlined" variant="standard">
            <FormLabel component="label" htmlFor="inbox-later-at">
              {t("inbox-later-at")}
            </FormLabel>
            <Input
              id="inbox-later-at"
              type="datetime-local"
              value={picking ?? ""}
              onChange={(event) => setPicking(event.target.value)}
              inputProps={{
                min: localField(new Date(now.getTime() + 2 * 60_000)),
                max: localField(new Date(now.getTime() + LATER_MAX_DAYS * 86_400_000)),
              }}
              aria-describedby="inbox-later-at-help"
            />
            <FormHelperText id="inbox-later-at-help">{t("inbox-later-note")}</FormHelperText>
          </FormControl>
        </DialogContent>
        <DialogActions>
          <Button variant="text" color="grey" onClick={() => setPicking(null)}>
            {t("inbox-later-cancel")}
          </Button>
          <Button
            variant="contained"
            disabled={!picking || !Number.isFinite(Date.parse(picking))}
            onClick={() => {
              const at = picking ? new Date(picking) : null;
              setPicking(null);
              if (at && Number.isFinite(at.getTime())) go(at);
            }}
          >
            {t("inbox-later-confirm")}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

// ---------- The answer, once the 24 hours closed ----------

function TemplateForm({
  conversation,
  templates,
  onActed,
  onOutcome,
  onSent,
}: {
  conversation: ConversationSummary;
  templates: TemplateOption[];
  onActed: () => void;
  onOutcome: (outcome: Outcome | null) => void;
  onSent: () => void;
}) {
  const t = useTranslations("product");
  const [templateId, setTemplateId] = useState("");
  const [values, setValues] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  // Until one is picked, the first approved template is the one in sight.
  const template = templates.find((option) => option.id === templateId) ?? templates[0] ?? null;
  const filled = template ? Array.from({ length: template.paramCount }, (_, index) => values[index] ?? "") : [];
  const templateReady = template !== null && filled.every((value) => value.trim() !== "");

  const send = async () => {
    if (!template || !templateReady || busy) return;
    setBusy(true);
    setErrorCode(null);
    onOutcome(null);
    onActed();
    const result = await sendMessage({
      conversationId: conversation.id,
      kind: "template",
      templateId: template.id,
      templateParams: filled.map((value) => value.trim()),
    }).catch(() => ({ ok: false, code: "failed" }));
    setBusy(false);
    if (!result.ok && result.code !== "not_sent" && result.code !== "unconfirmed") {
      setErrorCode(result.code);
      return;
    }
    setValues([]);
    if (result.code === "queued" || result.code === "not_sent" || result.code === "unconfirmed") {
      onOutcome({ kind: result.code });
    }
    onSent();
  };

  return (
    <Box className="flex flex-col gap-4">
      <Typography variant="body2" className="text-text-secondary">
        {t("inbox-template-intro")}
      </Typography>
      {templates.length === 0 ? (
        <Alert severity="info" className="neutral bg-background-paper/60!">
          {t("inbox-template-none")}
        </Alert>
      ) : (
        <>
          <FormControl fullWidth className="outlined" variant="standard">
            <FormLabel component="label" htmlFor="inbox-template" id="inbox-template-label">
              {t("inbox-template-select")}
            </FormLabel>
            <Select
              labelId="inbox-template-label"
              inputProps={{ id: "inbox-template" }}
              value={template?.id ?? ""}
              onChange={(event) => {
                setTemplateId(String(event.target.value));
                setValues([]);
                setErrorCode(null);
              }}
              disabled={busy}
            >
              {templates.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {template
            ? filled.map((value, index) => (
                <FormControl key={`${template.id}-${index}`} fullWidth className="outlined" variant="standard">
                  <FormLabel component="label" htmlFor={`inbox-template-value-${index}`}>
                    {t("inbox-template-value", { number: index + 1 })}
                  </FormLabel>
                  <Input
                    id={`inbox-template-value-${index}`}
                    value={value}
                    onChange={(event) => {
                      const next = [...filled];
                      next[index] = event.target.value;
                      setValues(next);
                      setErrorCode(null);
                    }}
                    disabled={busy}
                    inputProps={{ maxLength: 500 }}
                  />
                </FormControl>
              ))
            : null}

          {template ? (
            <Box className="flex flex-col gap-1">
              <Typography variant="subtitle2" component="p" className="mb-0">
                {t("inbox-template-preview")}
              </Typography>
              <Typography variant="body1" className="text-text-primary whitespace-pre-wrap">
                {[template.headerText, renderTemplate(template.body, filled), template.footerText]
                  .filter(Boolean)
                  .join("\n\n")}
              </Typography>
            </Box>
          ) : null}

          {errorCode ? (
            <Alert severity="error" className="neutral bg-background-paper/60!">
              {t(sendErrorKey(errorCode))}
            </Alert>
          ) : null}

          <Box>
            <Button
              variant="contained"
              startIcon={<NiSendRight size="medium" />}
              onClick={() => void send()}
              disabled={busy || !templateReady}
            >
              {busy ? t("inbox-sending") : t("inbox-template-send")}
            </Button>
          </Box>
        </>
      )}
    </Box>
  );
}

// ---------- A note of the team ----------

function NoteForm({
  conversation,
  me,
  team,
  onSaved,
}: {
  conversation: ConversationSummary;
  me: string;
  team: TeamPerson[];
  onSaved: () => void;
}) {
  const t = useTranslations("product");
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  // The people chosen from the menu, by id: a note calls those whose "@Name" is still in it.
  const [chosen, setChosen] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const typed = focused ? tokenBeforeCaret(text, caret, "@") : null;
  const options: TokenOption[] =
    typed === null
      ? []
      : team
          .filter((person) => person.id !== me && plain(person.name).includes(plain(typed)))
          .slice(0, 8)
          .map((person) => ({
            key: person.id,
            label: person.name,
            detail: person.firmFunction ? t(`team-function-${person.firmFunction}`) : undefined,
          }));
  const menu = useTokenMenu(options, typed !== null);

  const pick = (option: TokenOption) => {
    const next = replaceToken(text, caret, "@", `@${option.label} `);
    setText(next.text);
    setCaret(next.caret);
    setChosen((current) => new Map(current).set(option.key, option.label));
    window.requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const save = async () => {
    if (busy || text.trim() === "") return;
    setBusy(true);
    setErrorCode(null);
    const result = await addConversationNote({
      conversationId: conversation.id,
      body: text,
      mentions: mentionsIn(text, chosen),
    }).catch(() => ({ ok: false, code: "failed" }));
    setBusy(false);
    if (!result.ok) {
      setErrorCode(result.code);
      return;
    }
    setText("");
    setChosen(new Map());
    onSaved();
  };

  return (
    <Box className="flex flex-col gap-3">
      <Box className="relative">
        {typed !== null ? (
          <TokenMenu
            id="inbox-mention-menu"
            label={t("inbox-mention-menu")}
            options={options}
            active={menu.active}
            onPick={pick}
            empty={t("inbox-mention-nobody")}
            foot={
              <Typography variant="caption" className="text-text-secondary">
                {t("inbox-mention-foot")}
              </Typography>
            }
          />
        ) : null}
        <FormControl fullWidth className="outlined" variant="standard" error={Boolean(errorCode)}>
          <FormLabel component="label" htmlFor="inbox-note">
            {t("inbox-note-label")}
          </FormLabel>
          <Input
            id="inbox-note"
            inputRef={field}
            multiline
            minRows={2}
            maxRows={8}
            value={text}
            placeholder={t("inbox-note-placeholder")}
            onChange={(event) => {
              setText(event.target.value);
              setCaret((event.target as HTMLTextAreaElement).selectionStart ?? event.target.value.length);
              setErrorCode(null);
            }}
            onKeyDown={(event) => {
              if (menu.onKey(event, pick, () => setFocused(false))) return;
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void save();
              }
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={busy}
            className="bg-accent-3-light/10"
            inputProps={{
              maxLength: MAX_NOTE,
              onSelect: (event: React.SyntheticEvent<HTMLTextAreaElement>) =>
                setCaret(event.currentTarget.selectionStart ?? 0),
              "aria-autocomplete": "list",
              "aria-controls": menu.shown ? "inbox-mention-menu" : undefined,
              "aria-activedescendant": menu.shown ? `inbox-mention-menu-${menu.active}` : undefined,
            }}
            aria-describedby="inbox-note-help"
          />
          <FormHelperText id="inbox-note-help">
            {errorCode
              ? t(errorCode === "too_long" ? "inbox-note-too-long" : sendErrorKey(errorCode))
              : t("inbox-note-hint")}
          </FormHelperText>
        </FormControl>
      </Box>
      <Box className="flex justify-end">
        <Button variant="contained" onClick={() => void save()} disabled={busy || text.trim() === ""}>
          {busy ? t("inbox-note-saving") : t("inbox-note-save")}
        </Button>
      </Box>
    </Box>
  );
}
