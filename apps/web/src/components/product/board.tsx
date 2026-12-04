"use client";

import { useTranslations } from "next-intl";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Box, Typography } from "@mui/material";

import QuickActions, { type QuickAction } from "@/components/product/quick-actions";

/** A column of a board: its name and, where the board's user counts or sums, what it holds beyond the cards drawn. */
export type BoardColumn = {
  id: string;
  name: string;
  /** What the column is in the way: a column that closes (done, won) is tinted green, one that loses grey. */
  tone?: "neutral" | "done" | "won" | "lost";
  /** How many cards the column holds when it draws fewer (the latest done); its cards' count otherwise. */
  count?: number;
  /** What the column's cards add up to, already formatted ("R$ 12.400"). */
  sum?: string | null;
  /** What closes the column: "+ Incluir tarefa", "Ver as 12 feitas ›". */
  footer?: ReactNode;
  /** Whether a person may drop a card here (true by default): a column a card reaches by itself (the case opened) never is. */
  accepts?: boolean;
};

/** A card of a board. Its content is the board user's; the board draws its frame, its drag and its menu. */
export type BoardCard = {
  id: string;
  columnId: string;
  /** The card's name to assistive technology and in the menu that moves it ("Conferir a partilha"). */
  label: string;
  /** Whether a person may move it. ONE's own card never is: it moves as ONE's work goes. */
  movable: boolean;
  /** A card of ONE's own work, on the primary's tint. */
  tint?: "one" | null;
};

export type BoardMove = { cardId: string; columnId: string; beforeId: string | null };

const STAGE_TINT: Record<NonNullable<BoardColumn["tone"]>, string> = {
  neutral: "",
  done: "bg-success/10 text-success",
  won: "bg-success/10 text-success",
  lost: "bg-grey-100 text-text-secondary",
};

type Drag = { id: string; pointerId: number; startX: number; startY: number; x: number; y: number; active: boolean };

/**
 * A board of columns and cards (M7, the owner's canvas of 2026-12-03), shared by the firm's tasks, the funnel, the
 * content and the vacancies: the columns come from who uses it (the firm's, or a module's fixed ones), each card's
 * content is theirs, and the board draws the frame, the drag and the menu. A person moves a card by dragging it with the
 * mouse, by its grip on a touch screen, or with "Mover para" in its menu from the keyboard; the board shows the card in
 * its new place at once and gives the move to `onMove`, which says whether it was kept (the card goes back when it was
 * not). In `mode="one"` nobody drags: ONE moves the cards, and each card says what ONE changed in its own content. A
 * column that does not accept (`accepts: false`) is never a drop target nor offered in "Mover para".
 * Closest to the controladoria's board (`case-board.tsx`), which ONE alone moves and holds no cards of its own; nothing
 * of the catalog drew a board a person moves.
 */
export default function Board({
  label,
  columns,
  cards,
  renderCard,
  onMove,
  cardActions,
  mode = "drag",
  disabled = false,
}: {
  /** The board's name to assistive technology ("Quadro de tarefas"). */
  label: string;
  columns: BoardColumn[];
  /** The cards, in their order within each column. */
  cards: BoardCard[];
  renderCard: (card: BoardCard) => ReactNode;
  /** Keeps a move; false (or a rejection) and the card goes back where it was. */
  onMove?: (move: BoardMove) => Promise<boolean> | boolean;
  /** What else a card's menu offers, after "Mover para". */
  cardActions?: (card: BoardCard) => QuickAction[];
  mode?: "drag" | "one";
  /** While something else writes: nothing moves, the menus stay. */
  disabled?: boolean;
}) {
  const t = useTranslations("product");
  const [pending, setPending] = useState<BoardMove | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [target, setTarget] = useState<{ columnId: string; beforeId: string | null } | null>(null);
  const [announce, setAnnounce] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canMove = mode === "drag" && !disabled && Boolean(onMove);

  // The cards as drawn: a move under way shown in its new place.
  const shown = useMemo(() => {
    if (!pending) return cards;
    const moving = cards.find((card) => card.id === pending.cardId);
    if (!moving) return cards;
    const rest = cards.filter((card) => card.id !== pending.cardId);
    const moved = { ...moving, columnId: pending.columnId };
    const at = pending.beforeId ? rest.findIndex((card) => card.id === pending.beforeId) : -1;
    if (at >= 0) return [...rest.slice(0, at), moved, ...rest.slice(at)];
    const lastOfColumn = rest.map((card) => card.columnId).lastIndexOf(pending.columnId);
    return lastOfColumn >= 0
      ? [...rest.slice(0, lastOfColumn + 1), moved, ...rest.slice(lastOfColumn + 1)]
      : [...rest, moved];
  }, [cards, pending]);

  // A move the board's user kept comes back in `cards`: the pending one is no longer needed.
  useEffect(() => {
    if (!pending) return;
    const card = cards.find((item) => item.id === pending.cardId);
    if (card && card.columnId === pending.columnId) setPending(null);
  }, [cards, pending]);

  const move = useCallback(
    async (next: BoardMove) => {
      if (!onMove || !canMove) return;
      const card = cards.find((item) => item.id === next.cardId);
      if (!card || !card.movable) return;
      if (columns.find((item) => item.id === next.columnId)?.accepts === false) return;
      if (card.columnId === next.columnId && next.beforeId === null) {
        const inColumn = cards.filter((item) => item.columnId === next.columnId);
        if (inColumn[inColumn.length - 1]?.id === card.id) return;
      }
      setPending(next);
      const column = columns.find((item) => item.id === next.columnId);
      let kept = false;
      try {
        kept = await onMove(next);
      } catch {
        kept = false;
      }
      if (!kept) setPending(null);
      setAnnounce(kept && column ? t("board-moved", { card: card.label, column: column.name }) : "");
    },
    [canMove, cards, columns, onMove, t],
  );

  // Where the pointer is: the column under it, and the card it stands above.
  const locate = useCallback(
    (x: number, y: number, dragging: string): { columnId: string; beforeId: string | null } | null => {
      const under = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-board-column]");
      if (!under || !rootRef.current?.contains(under)) return null;
      const columnId = under.dataset.boardColumn ?? "";
      if (columns.find((item) => item.id === columnId)?.accepts === false) return null;
      const items = Array.from(under.querySelectorAll<HTMLElement>("[data-board-card]")).filter(
        (element) => element.dataset.boardCard !== dragging,
      );
      const before = items.find((element) => {
        const box = element.getBoundingClientRect();
        return y < box.top + box.height / 2;
      });
      return { columnId, beforeId: before?.dataset.boardCard ?? null };
    },
    [columns],
  );

  const startDrag = (event: ReactPointerEvent<HTMLElement>, card: BoardCard, fromGrip: boolean) => {
    if (!canMove || !card.movable) return;
    // The mouse drags the whole card; a finger only its grip, so the page still scrolls under it.
    if (event.pointerType !== "mouse" && !fromGrip) return;
    if (event.button !== 0) return;
    const inner = (event.target as HTMLElement).closest("button, a, input, textarea, [role='menuitem']");
    if (inner && !fromGrip) return;
    setDrag({
      id: card.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      active: false,
    });
  };

  useEffect(() => {
    if (!drag) return;
    const onMovePointer = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      const far = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 6;
      if (!drag.active && !far) return;
      event.preventDefault();
      setDrag({ ...drag, x: event.clientX, y: event.clientY, active: true });
      setTarget(locate(event.clientX, event.clientY, drag.id));
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      const where = drag.active ? locate(event.clientX, event.clientY, drag.id) : null;
      setDrag(null);
      setTarget(null);
      if (where) void move({ cardId: drag.id, columnId: where.columnId, beforeId: where.beforeId });
    };
    const onCancel = () => {
      setDrag(null);
      setTarget(null);
    };
    window.addEventListener("pointermove", onMovePointer, { passive: false });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    return () => {
      window.removeEventListener("pointermove", onMovePointer);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };
  }, [drag, locate, move]);

  // A click that ended a drag is no click on the card.
  const swallowClick = useRef(false);
  useEffect(() => {
    if (drag?.active) swallowClick.current = true;
  }, [drag]);

  const dragged = drag?.active ? shown.find((card) => card.id === drag.id) : null;

  return (
    <Box ref={rootRef} role="region" aria-label={label} className="overflow-x-auto pb-2">
      <Box
        className="grid gap-3"
        style={{ gridTemplateColumns: `repeat(${Math.max(columns.length, 1)}, minmax(15rem, 1fr))` }}
      >
        {columns.map((column) => {
          const inColumn = shown.filter((card) => card.columnId === column.id);
          const isTarget = target?.columnId === column.id;
          return (
            <Box
              key={column.id}
              component="section"
              aria-labelledby={`board-column-${column.id}`}
              data-board-column={column.id}
              className={`flex min-h-40 flex-col gap-2 rounded-xl p-2 transition-colors ${
                isTarget ? "bg-primary-light/10 outline-primary outline-2 outline-dashed" : "bg-grey-50"
              }`}
            >
              <Box className="flex items-center gap-2 px-1 pt-1">
                <Typography id={`board-column-${column.id}`} component="h3" variant="subtitle2" className="mb-0">
                  {column.name}
                </Typography>
                <Box
                  component="span"
                  className={`rounded-full px-2 text-xs font-semibold ${STAGE_TINT[column.tone ?? "neutral"] || "bg-background-paper text-text-secondary"}`}
                >
                  {column.count ?? inColumn.length}
                </Box>
                {column.sum ? (
                  <Typography component="span" variant="body2" className="text-text-secondary ml-auto font-semibold">
                    {column.sum}
                  </Typography>
                ) : null}
              </Box>

              <Box component="ul" className="m-0 flex list-none flex-col gap-2 p-0">
                {inColumn.map((card) => {
                  const others = columns.filter((item) => item.id !== card.columnId && item.accepts !== false);
                  const actions: QuickAction[] = [
                    ...(canMove && card.movable
                      ? others.map((item) => ({
                          key: `move:${item.id}`,
                          label: t("board-move-to", { column: item.name }),
                          onClick: () => void move({ cardId: card.id, columnId: item.id, beforeId: null }),
                        }))
                      : []),
                    ...(cardActions?.(card) ?? []),
                  ];
                  const beingDragged = drag?.active && drag.id === card.id;
                  const markBefore = isTarget && target?.beforeId === card.id && drag?.id !== card.id;
                  return (
                    <Box component="li" key={card.id} data-board-card={card.id} className="relative">
                      {markBefore ? <Box aria-hidden className="bg-primary mb-2 h-0.5 rounded-full" /> : null}
                      <Box
                        component="article"
                        aria-label={card.label}
                        onPointerDown={(event: ReactPointerEvent<HTMLElement>) => startDrag(event, card, false)}
                        onClickCapture={(event) => {
                          if (swallowClick.current) {
                            swallowClick.current = false;
                            event.stopPropagation();
                            event.preventDefault();
                          }
                        }}
                        className={`flex gap-1 rounded-xl border p-3 shadow-xs ${
                          card.tint === "one"
                            ? "border-primary-light/40 bg-primary-light/5"
                            : "border-grey-100 bg-background-paper"
                        } ${canMove && card.movable ? "cursor-grab" : ""} ${beingDragged ? "opacity-40" : ""}`}
                      >
                        {canMove && card.movable ? (
                          <Box
                            component="span"
                            aria-hidden
                            onPointerDown={(event: ReactPointerEvent<HTMLElement>) => {
                              event.stopPropagation();
                              startDrag(event, card, true);
                            }}
                            className="text-text-disabled -ml-1 flex w-4 shrink-0 cursor-grab touch-none items-start justify-center pt-0.5 select-none"
                          >
                            <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden>
                              <circle cx="2.5" cy="3" r="1.5" />
                              <circle cx="7.5" cy="3" r="1.5" />
                              <circle cx="2.5" cy="8" r="1.5" />
                              <circle cx="7.5" cy="8" r="1.5" />
                              <circle cx="2.5" cy="13" r="1.5" />
                              <circle cx="7.5" cy="13" r="1.5" />
                            </svg>
                          </Box>
                        ) : null}
                        <Box className="min-w-0 flex-1">{renderCard(card)}</Box>
                        {actions.length > 0 ? (
                          <Box className="-mt-1 -mr-1 shrink-0">
                            <QuickActions label={t("board-card-actions", { card: card.label })} actions={actions} />
                          </Box>
                        ) : null}
                      </Box>
                    </Box>
                  );
                })}
                {isTarget && target?.beforeId === null ? (
                  <Box component="li" aria-hidden className="bg-primary h-0.5 rounded-full" />
                ) : null}
              </Box>

              {inColumn.length === 0 && !isTarget ? (
                <Box className="border-grey-200 text-text-secondary rounded-xl border border-dashed px-3 py-4 text-center text-sm">
                  {t("board-empty-column")}
                </Box>
              ) : null}

              {column.footer ? <Box className="px-1">{column.footer}</Box> : null}
            </Box>
          );
        })}
      </Box>

      {dragged ? (
        <Box
          aria-hidden
          className="border-primary bg-background-paper pointer-events-none fixed z-50 max-w-64 rounded-xl border px-3 py-2 text-sm font-semibold shadow-lg"
          style={{ left: (drag?.x ?? 0) + 8, top: (drag?.y ?? 0) + 8 }}
        >
          {dragged.label}
        </Box>
      ) : null}

      <Box component="span" role="status" aria-live="polite" className="sr-only">
        {announce}
      </Box>
    </Box>
  );
}
