"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useState } from "react";

import { Box, Paper, Typography } from "@mui/material";

import { cn } from "@/lib/utils";

/** One choice of the menu a slash or an at opens in a text being written. */
export type TokenOption = { key: string; label: string; detail?: string };

/**
 * The menu under a text being written that a slash (the firm's quick replies) or an at (the people of the firm) opens:
 * the choices that match what was typed after the mark, the first one marked, moved through with the arrows and taken
 * with Enter or Tab, closed with Escape. The field keeps the focus all along: it says which choice is marked to a screen
 * reader (`aria-activedescendant`).
 */
export function useTokenMenu(options: readonly TokenOption[], open: boolean) {
  const [active, setActive] = useState(0);
  const count = options.length;
  // A new search starts on its first choice.
  const first = options[0]?.key ?? "";
  useEffect(() => setActive(0), [first, count, open]);
  const shown = open && count > 0;

  /** The key the field was pressed with, taken when it moves or takes a choice of the menu; true when it did. */
  const onKey = (event: KeyboardEvent, pick: (option: TokenOption) => void, close: () => void): boolean => {
    if (!shown) return false;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((value) => (value + 1) % count);
      return true;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((value) => (value - 1 + count) % count);
      return true;
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      pick(options[Math.min(active, count - 1)]);
      return true;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return true;
    }
    return false;
  };

  return { active: Math.min(active, Math.max(0, count - 1)), shown, onKey };
}

/** The list of the menu, drawn over the field's top edge so it never pushes the conversation. */
export default function TokenMenu({
  id,
  label,
  options,
  active,
  onPick,
  empty,
  foot,
}: {
  /** The list's id: the field names it (`aria-controls`), and each choice is `${id}-${index}`. */
  id: string;
  label: string;
  options: readonly TokenOption[];
  active: number;
  onPick: (option: TokenOption) => void;
  /** What the menu says when nothing matches. */
  empty?: string;
  /** One line under the choices: where they are kept. */
  foot?: ReactNode;
}) {
  return (
    <Paper
      elevation={6}
      className="absolute right-0 bottom-full left-0 z-10 mb-2 max-h-72 overflow-y-auto rounded-2xl p-1.5"
    >
      <Box component="ul" id={id} role="listbox" aria-label={label} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {options.map((option, index) => (
          <Box
            component="li"
            key={option.key}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            // The field keeps the focus: a press on a choice takes it before the field would lose it.
            onMouseDown={(event) => {
              event.preventDefault();
              onPick(option);
            }}
            className={cn(
              "flex cursor-pointer flex-col gap-0.5 rounded-xl px-3 py-2",
              index === active ? "bg-grey-50" : "hover:bg-grey-25",
            )}
          >
            <Typography variant="body2" component="span" className="text-text-primary font-semibold">
              {option.label}
            </Typography>
            {option.detail ? (
              <Typography variant="caption" component="span" className="text-text-secondary line-clamp-2">
                {option.detail}
              </Typography>
            ) : null}
          </Box>
        ))}
      </Box>
      {options.length === 0 && empty ? (
        <Typography variant="body2" className="text-text-secondary px-3 py-2">
          {empty}
        </Typography>
      ) : null}
      {foot ? <Box className="border-grey-100 mt-1 border-t px-3 pt-2 pb-1">{foot}</Box> : null}
    </Paper>
  );
}

/**
 * A note or a room's message with the people it calls marked: each "@Name" of a person of the firm in a tint, the words
 * in the text's colour. The longest name is tried first, so "@Ana Paula" is never read as "@Ana".
 */
export function MentionText({ body, names }: { body: string; names: readonly string[] }) {
  const known = [...new Set(names.filter((name) => name.trim() !== ""))].sort((a, b) => b.length - a.length);
  if (known.length === 0 || !body.includes("@")) return <>{body}</>;
  const parts: ReactNode[] = [];
  let rest = body;
  let index = 0;
  while (rest.length > 0) {
    const at = rest.indexOf("@");
    if (at < 0) {
      parts.push(rest);
      break;
    }
    const name = known.find((item) => rest.startsWith(item, at + 1));
    if (!name) {
      parts.push(rest.slice(0, at + 1));
      rest = rest.slice(at + 1);
      continue;
    }
    if (at > 0) parts.push(rest.slice(0, at));
    parts.push(
      <Box
        component="strong"
        key={`mention-${index}`}
        className="bg-primary-light/15 text-text-primary rounded px-0.5 font-bold"
      >
        @{name}
      </Box>,
    );
    index += 1;
    rest = rest.slice(at + 1 + name.length);
  }
  return <>{parts}</>;
}

/** The people a text still calls: those chosen from the menu whose "@Name" is still in it. */
export function mentionsIn(text: string, chosen: ReadonlyMap<string, string>): string[] {
  return [...chosen.entries()].filter(([, name]) => text.includes(`@${name}`)).map(([id]) => id);
}
