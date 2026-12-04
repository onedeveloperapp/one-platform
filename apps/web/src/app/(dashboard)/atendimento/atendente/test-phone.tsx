"use client";

import { useTranslations } from "next-intl";
import { type FormEvent, useEffect, useRef, useState } from "react";

import { Box, Button, Card, CardContent, IconButton, MenuItem, TextField, Typography } from "@mui/material";

import CardTitle from "@/components/product/card-title";
import MessageBubble from "@/components/product/message-bubble";
import StateLine from "@/components/product/state-line";
import StatusChip from "@/components/product/status-chip";
import NiPhone from "@/icons/nexture/ni-phone";
import NiSendRight from "@/icons/nexture/ni-send-right";
import { testAttendant } from "@/lib/conversations/attendant-actions";
import {
  MOST_TEST_LINES,
  MOST_TEST_TEXT,
  TEST_START,
  type TestLine,
  type TestNote,
  type TestState,
} from "@/lib/conversations/attendant-test";

/** A line of the phone's screen: what somebody said (with what ONE read, under ONE's answer), or what ONE read alone. */
type Shown = { kind: "line"; line: TestLine; note: TestNote | null } | { kind: "note"; note: TestNote };

const FAILED_KEY: Record<string, string> = {
  not_authorized: "attendant-test-error-not-authorized",
  not_allowed_in_support_session: "attendant-test-error-support",
  not_found: "attendant-test-error-not-found",
  second_factor_required: "attendant-test-error-second-factor",
  too_many: "attendant-test-error-too-many",
};

/** Who said a line, for a screen reader. */
const SAID_KEY: Record<TestLine["from"], string> = {
  person: "attendant-test-person-said",
  one: "attendant-test-one-said",
};

/** Who the person on the phone plays: somebody new, or the client of one of the firm's cases. */
export type TestCaseOption = { id: string; seq: number; client: string };

/**
 * The test phone of the Atendente page (migration 0344): who manages the attendant writes as somebody would and reads
 * what the attendant would answer, with the firm's own AI, as the page is now (its name, its profile, its scripts,
 * its colleagues, its words). Under each answer, what ONE read and what it would do. It never opens a case, sends
 * nothing and enters no conversation; only the AI's own record is kept, and its answers never wait for approval.
 */
export function useTestPhone() {
  const [who, setWho] = useState("new");
  const [shown, setShown] = useState<Shown[]>([]);
  const [state, setState] = useState<TestState>(TEST_START);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const lines = shown.flatMap((item) => (item.kind === "line" ? [item.line] : []));
  const full = lines.length >= MOST_TEST_LINES;

  const restart = (next?: string) => {
    if (next !== undefined) setWho(next);
    setShown([]);
    setState(TEST_START);
    setFailure(null);
  };

  /** Sends the person's line; false when it did not go, so the text stays in the field. */
  const send = async (text: string): Promise<boolean> => {
    const clean = text.trim().slice(0, MOST_TEST_TEXT);
    if (!clean || busy || full) return false;
    const before = shown;
    const said: Shown = { kind: "line", line: { from: "person", text: clean }, note: null };
    setShown([...before, said]);
    setBusy(true);
    setFailure(null);
    const answer = await testAttendant({ who, lines: [...lines, said.line], state }).catch(() => null);
    setBusy(false);
    if (!answer || !answer.ok) {
      setShown(before);
      setFailure(answer ? (FAILED_KEY[answer.code] ?? "attendant-test-error") : "attendant-test-error");
      return false;
    }
    const { reply, note } = answer.answer;
    setShown([
      ...before,
      said,
      reply ? { kind: "line", line: { from: "one", text: reply }, note } : { kind: "note", note },
    ]);
    setState(answer.answer.state);
    return true;
  };

  return { who, shown, busy, failure, full, restart, send };
}

export type TestPhone = ReturnType<typeof useTestPhone>;

export default function TestPhoneCard({
  phone,
  firm,
  cases,
}: {
  phone: TestPhone;
  firm: string;
  cases: TestCaseOption[];
}) {
  const t = useTranslations("product");
  const [text, setText] = useState("");
  const list = useRef<HTMLUListElement | null>(null);
  const noteWords = (note: TestNote) => t(note.key, note.values);
  const initials = firm
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  // The newest line in view, inside the phone only.
  useEffect(() => {
    const box = list.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [phone.shown.length, phone.busy]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await phone.send(text)) setText("");
  };

  return (
    <Card component="section" aria-labelledby="attendant-test">
      <CardContent className="flex flex-col gap-3">
        <CardTitle
          id="attendant-test"
          icon={<NiPhone size="medium" />}
          title={t("attendant-test-title")}
          description={t("attendant-test-hint")}
          chip={<StatusChip tone="info" label={t("attendant-test-chip")} />}
        />
        <TextField
          select
          size="small"
          label={t("attendant-test-who")}
          value={phone.who}
          onChange={(event) => phone.restart(event.target.value)}
          disabled={phone.busy}
        >
          <MenuItem value="new">{t("attendant-test-who-new")}</MenuItem>
          {cases.map((option) => (
            <MenuItem key={option.id} value={option.id}>
              {option.client
                ? t("attendant-test-who-case", { client: option.client, seq: option.seq })
                : t("attendant-test-who-case-only", { seq: option.seq })}
            </MenuItem>
          ))}
        </TextField>

        <Box className="border-grey-100 flex flex-col overflow-hidden rounded-2xl border">
          <Box className="border-grey-100 bg-grey-25 flex items-center gap-2 border-b px-3 py-2">
            <Box
              aria-hidden
              className="bg-primary/15 text-primary flex h-8 w-8 flex-none items-center justify-center rounded-full text-xs font-semibold"
            >
              {initials}
            </Box>
            <Typography variant="subtitle2" component="p" className="mb-0 truncate">
              {firm}
            </Typography>
          </Box>
          <Box
            component="ul"
            ref={list}
            aria-live="polite"
            aria-label={t("attendant-test-lines")}
            className="m-0 flex h-96 list-none flex-col gap-2 overflow-y-auto p-3"
          >
            {phone.shown.length === 0 ? (
              <Box component="li" className="text-text-secondary m-auto px-4 text-center">
                <Typography variant="body2">{t("attendant-test-empty")}</Typography>
              </Box>
            ) : null}
            {phone.shown.map((item, index) =>
              item.kind === "line" ? (
                <MessageBubble
                  key={index}
                  side={item.line.from === "person" ? "in" : "out"}
                  sideLabel={t(SAID_KEY[item.line.from])}
                  meta={item.note ? noteWords(item.note) : undefined}
                >
                  {item.line.text}
                </MessageBubble>
              ) : (
                <Box key={index} component="li" className="px-2">
                  <Typography variant="caption" className="text-text-secondary block text-center">
                    {noteWords(item.note)}
                  </Typography>
                </Box>
              ),
            )}
            {phone.busy ? (
              <Box component="li" className="flex justify-end">
                <Typography variant="caption" className="text-text-secondary">
                  {t("attendant-test-writing")}
                </Typography>
              </Box>
            ) : null}
          </Box>
          <Box
            component="form"
            onSubmit={submit}
            className="border-grey-100 flex items-center gap-2 border-t px-2 py-2"
          >
            <TextField
              size="small"
              fullWidth
              value={text}
              onChange={(event) => setText(event.target.value.slice(0, MOST_TEST_TEXT))}
              placeholder={t("attendant-test-placeholder")}
              slotProps={{ htmlInput: { "aria-label": t("attendant-test-placeholder") } }}
              disabled={phone.full}
            />
            <IconButton
              type="submit"
              aria-label={t("attendant-test-send")}
              disabled={phone.busy || phone.full || !text.trim()}
            >
              <NiSendRight size="medium" />
            </IconButton>
          </Box>
        </Box>

        {phone.failure ? <StateLine tone="failed">{t(phone.failure)}</StateLine> : null}
        {phone.full ? <StateLine tone="info">{t("attendant-test-full", { count: MOST_TEST_LINES })}</StateLine> : null}
        <Box className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="text" size="small" color="grey" onClick={() => phone.restart()} disabled={phone.busy}>
            {t("attendant-test-restart")}
          </Button>
          <Typography variant="caption" className="text-text-secondary">
            {t("attendant-test-ai")}
          </Typography>
        </Box>
      </CardContent>
    </Card>
  );
}
