"use client";

import TokenMenu, { mentionsIn, MentionText, type TokenOption, useTokenMenu } from "./token-menu";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Box,
  Button,
  Card,
  CardContent,
  FormControl,
  FormHelperText,
  FormLabel,
  Input,
  Typography,
} from "@mui/material";

import EmptyState from "@/components/product/empty-state";
import MessageBubble from "@/components/product/message-bubble";
import IllustrationSupport from "@/icons/illustrations/illustration-support";
import NiArrowLeft from "@/icons/nexture/ni-arrow-left";
import NiSendRight from "@/icons/nexture/ni-send-right";
import { markRoomRead, postRoomMessage } from "@/lib/whatsapp/attendance-actions";
import { replaceToken, type RoomThread as Room, sendErrorKey, tokenBeforeCaret } from "@/lib/whatsapp/conversations";

/** The longest message of a room (`post_room_message`). */
const MAX_BODY = 2000;

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

/**
 * A room of the team inside ONE (0329, the canvas the owner approved on 2026-12-03): its people talk among themselves
 * beside the conversations, never to a client. An at calls a colleague of the room, who is told on the bell and in
 * their browser. Opening the room is reading it.
 */
export default function RoomThread({
  room,
  unread,
  supportVisit,
  backHref,
  manages,
  onChanged,
}: {
  room: Room;
  /** What of others waited in it when the page was read: opening it reads them. */
  unread: number;
  supportVisit: boolean;
  backHref: string;
  /** The person manages the firm's rooms: who is in them is changed on their page. */
  manages: boolean;
  onChanged: () => void;
}) {
  const t = useTranslations("product");
  const log = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [chosen, setChosen] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const lastId = room.messages.length > 0 ? room.messages[room.messages.length - 1].id : null;
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [lastId]);

  // Opening the room is reading what others wrote in it. A support visit leaves it as it found it.
  const roomId = room.id;
  useEffect(() => {
    if (unread === 0 || supportVisit) return;
    void markRoomRead(roomId).then((result) => {
      if (result.ok) onChanged();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, unread, supportVisit]);

  const typed = focused ? tokenBeforeCaret(text, caret, "@") : null;
  const options: TokenOption[] =
    typed === null
      ? []
      : room.people
          .filter((person) => plain(person.name).includes(plain(typed)))
          .slice(0, 8)
          .map((person) => ({ key: person.id, label: person.name }));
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

  const send = async () => {
    if (busy || text.trim() === "") return;
    setBusy(true);
    setErrorCode(null);
    const result = await postRoomMessage({ roomId: room.id, body: text, mentions: mentionsIn(text, chosen) }).catch(
      () => ({ ok: false, code: "failed" }),
    );
    setBusy(false);
    if (!result.ok) {
      setErrorCode(result.code);
      return;
    }
    setText("");
    setChosen(new Map());
    onChanged();
  };

  const names = room.people.map((person) => person.name);

  return (
    <Card component="section" aria-labelledby="inbox-room">
      <CardContent className="flex flex-col gap-4">
        <Button
          href={backHref}
          LinkComponent={Link}
          variant="text"
          color="grey"
          size="small"
          startIcon={<NiArrowLeft size="medium" />}
          className="self-start lg:hidden"
        >
          {t("inbox-back")}
        </Button>
        <Box className="flex flex-wrap items-start justify-between gap-2">
          <Box className="flex min-w-0 flex-col gap-0.5">
            <Typography id="inbox-room" variant="h6" component="h2" className="mb-0 break-words">
              {t("inbox-room-name", { name: room.name })}
            </Typography>
            <Typography variant="body2" className="text-text-secondary">
              {t("inbox-room-people", { count: room.people.length + 1 })}
            </Typography>
          </Box>
          {manages && !supportVisit ? (
            <Button href="/atendimento/salas" LinkComponent={Link} variant="outlined" color="grey" size="small">
              {t("inbox-room-manage")}
            </Button>
          ) : null}
        </Box>

        <Box
          ref={log}
          className="border-grey-100 max-h-[60vh] min-h-48 overflow-y-auto border-y py-4"
          tabIndex={0}
          role="log"
          aria-label={t("inbox-room-log", { name: room.name })}
        >
          {room.olderHidden ? (
            <Typography variant="body2" className="text-text-secondary mb-4 text-center">
              {t("inbox-older-hidden")}
            </Typography>
          ) : null}
          {room.messages.length === 0 ? (
            <EmptyState
              illustration={<IllustrationSupport />}
              title={t("inbox-room-empty-title")}
              description={t("inbox-room-empty-body")}
              framed={false}
              titleAs="h3"
            />
          ) : (
            <Box component="ul" className="m-0 flex list-none flex-col gap-3 p-0">
              {room.messages.map((message) => (
                <MessageBubble
                  key={message.id}
                  side={message.mine ? "out" : "in"}
                  sideLabel={
                    message.mine
                      ? t("inbox-room-said-you")
                      : t("inbox-room-said", { name: message.authorName ?? t("inbox-room-someone") })
                  }
                  meta={
                    <>
                      {!message.mine ? <span>{message.authorName ?? t("inbox-room-someone")}</span> : null}
                      <span>{message.momentLabel}</span>
                    </>
                  }
                >
                  <MentionText body={message.body} names={names} />
                </MessageBubble>
              ))}
            </Box>
          )}
        </Box>

        {supportVisit ? (
          <Typography variant="body2" className="text-text-secondary">
            {t("inbox-composer-read-only")}
          </Typography>
        ) : (
          <Box className="flex flex-col gap-3">
            <Box className="relative">
              {typed !== null ? (
                <TokenMenu
                  id="inbox-room-mention-menu"
                  label={t("inbox-mention-menu")}
                  options={options}
                  active={menu.active}
                  onPick={pick}
                  empty={t("inbox-mention-nobody-room")}
                  foot={
                    <Typography variant="caption" className="text-text-secondary">
                      {t("inbox-room-mention-foot")}
                    </Typography>
                  }
                />
              ) : null}
              <FormControl fullWidth className="outlined" variant="standard" error={Boolean(errorCode)}>
                <FormLabel component="label" htmlFor="inbox-room-composer">
                  {t("inbox-room-composer", { name: room.name })}
                </FormLabel>
                <Input
                  id="inbox-room-composer"
                  inputRef={field}
                  multiline
                  minRows={2}
                  maxRows={8}
                  value={text}
                  placeholder={t("inbox-room-placeholder")}
                  onChange={(event) => {
                    setText(event.target.value);
                    setCaret((event.target as HTMLTextAreaElement).selectionStart ?? event.target.value.length);
                    setErrorCode(null);
                  }}
                  onKeyDown={(event) => {
                    if (menu.onKey(event, pick, () => setFocused(false))) return;
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void send();
                    }
                  }}
                  onFocus={() => setFocused(true)}
                  onBlur={() => setFocused(false)}
                  disabled={busy}
                  inputProps={{
                    maxLength: MAX_BODY,
                    onSelect: (event: React.SyntheticEvent<HTMLTextAreaElement>) =>
                      setCaret(event.currentTarget.selectionStart ?? 0),
                    "aria-autocomplete": "list",
                    "aria-controls": menu.shown ? "inbox-room-mention-menu" : undefined,
                    "aria-activedescendant": menu.shown ? `inbox-room-mention-menu-${menu.active}` : undefined,
                  }}
                  aria-describedby="inbox-room-help"
                />
                <FormHelperText id="inbox-room-help">
                  {errorCode ? t(sendErrorKey(errorCode)) : t("inbox-composer-help")}
                </FormHelperText>
              </FormControl>
            </Box>
            <Box className="flex justify-end">
              <Button
                variant="contained"
                startIcon={<NiSendRight size="medium" />}
                onClick={() => void send()}
                disabled={busy || text.trim() === ""}
              >
                {busy ? t("inbox-sending") : t("inbox-send")}
              </Button>
            </Box>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
