import AgendaCalendar from "./agenda-calendar";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import { readAgendaItems } from "@/lib/agenda/agenda";
import type { AgendaPlace } from "@/lib/agenda/calendars";
import catalog from "@flyee/content/messages/pt-BR.json";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The Agenda in calendars (M7, item G), drawn from invented items: each calendar in its colour, the people as
// calendars, the days with no deadline in a band, the month's days the arrows move between, and a day opened whole.

const ANA = "a1000000-0000-4000-8000-000000000001";
const CAIO = "a1000000-0000-4000-8000-000000000002";

const items = readAgendaItems(
  {
    deadlines: [
      {
        id: "d1",
        act: "replica",
        act_name: "Réplica",
        title: "Réplica",
        status: "confirmed",
        due_on: "2026-11-23",
        starts_on: "2026-11-02",
        explanation: null,
        case_id: "c1",
        case_seq: 12,
        is_test: false,
        cnj: "1000301-27.2099.8.09.0100",
        court: "TJGO",
        changed_at: null,
        people: [CAIO],
      },
    ],
    hearings: [
      {
        id: "h1",
        kind: "conciliacao",
        mode: "videoconferencia",
        status: "scheduled",
        starts_at: "2026-11-12T13:00:00Z",
        time_zone: "America/Sao_Paulo",
        case_id: "c2",
        case_seq: 13,
        is_test: false,
        cnj: "1000302-12.2099.8.09.0100",
        court: "TJGO",
        attendee_user_id: ANA,
        changed_at: null,
        people: [ANA],
      },
    ],
    tasks: [
      {
        id: "t1",
        title: "Separar as provas",
        starts_on: "2026-11-12",
        done: false,
        case_id: "c2",
        case_seq: 13,
        is_test: false,
        people: [CAIO],
      },
    ],
    publications: [
      {
        id: "p1",
        available_on: "2026-11-12",
        court: "TJGO",
        cnj: "10003047920998090100",
        kind: "Intimação",
        document_type: null,
        category: null,
        ack_owed: false,
        case_id: null,
        case_seq: null,
        is_test: false,
      },
    ],
    court_days: [
      {
        court: "TJGO",
        day: "2026-11-27",
        kind: "closed",
        label: "Expediente suspenso",
        proceeding_kinds: [],
        systems: [],
        comarcas: [],
      },
      {
        court: "TJSP",
        day: "2026-11-26",
        kind: "closed",
        label: "Ponto facultativo",
        proceeding_kinds: [],
        systems: [],
        comarcas: [],
      },
    ],
    court_places: [{ court: "TJGO", kind: "juizado", system: "projudi", comarca: "Goiânia" }],
    // Lúcia's meeting with Caio on the 17th, set by ONE, her case paused until it (0352).
    meetings: [
      {
        id: "m1",
        status: "scheduled",
        outcome: null,
        starts_at: "2026-11-17T17:00:00Z",
        ends_at: "2026-11-17T17:30:00Z",
        mode: "office",
        time_zone: "America/Sao_Paulo",
        contact: "Lúcia Andrade",
        blocks: true,
        by_one: true,
        conversation_id: "w1",
        case_id: "c3",
        case_seq: 14,
        is_test: false,
        changed_at: null,
        people: [CAIO],
      },
    ],
    duration_minutes: 60,
  },
  2,
);

vi.mock("@/lib/agenda/actions", () => ({
  readAgenda: vi.fn(async () => ({
    ok: true,
    items,
    internalDays: 2,
    internalByAct: {},
    acts: [],
    me: { id: ANA, wholeFirm: false, digestOn: true, calendarAt: null, setsInternalDays: false },
  })),
}));
// The panels of "Adicionar" are their own screens' (the case's lawsuit picker, the board's task): here, only who opens.
vi.mock("@/components/layout/add/add-panel", () => ({
  default: ({ kind }: { kind: string }) => <div role="dialog" aria-label={`add-${kind}`} />,
}));
vi.mock("@/components/tasks/task-panel", () => ({
  default: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="task" /> : null),
}));

const PLACE: AgendaPlace & { mode: "mes" | "semana" | "dia" } = {
  mode: "mes",
  day: "2026-11-12",
  calendarsOff: [],
  peopleOff: [],
  module: null,
};

function Screen({
  place = {},
  today = "2026-11-10",
  adds = ["deadline", "hearing", "task"],
  onPlace = () => undefined,
}: {
  place?: Partial<AgendaPlace>;
  today?: string;
  adds?: ("deadline" | "hearing" | "task")[];
  onPlace?: (next: AgendaPlace, how: "push" | "replace") => void;
}) {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={{ product: catalog.product }} timeZone="America/Sao_Paulo">
      <AgendaCalendar
        place={{ ...PLACE, ...place } as typeof PLACE}
        today={today}
        meId={ANA}
        colleagues={[
          { id: ANA, name: "Ana Lima" },
          { id: CAIO, name: "Caio Rocha" },
        ]}
        adds={adds}
        onPlace={onPlace}
      />
    </NextIntlClientProvider>
  );
}

/**
 * The month's own day of a date: the grid's days are a roving tab stop the arrows move, the small month's are not,
 * and the phone's cards are buttons of their own.
 */
async function monthDay(name: RegExp): Promise<HTMLElement> {
  // The small month is drawn at once; the month's grid once the days are read. Read by the label itself: a query by
  // role names every button of the month at each try, too slow for a busy machine.
  return waitFor(
    () => {
      const cell = [...document.querySelectorAll<HTMLElement>("button[aria-label][tabindex]")].find(
        (button) =>
          !button.classList.contains("MuiButtonBase-root") && name.test(button.getAttribute("aria-label") ?? ""),
      );
      if (!cell) throw new Error(`no day of the month named ${name}`);
      return cell;
    },
    { timeout: 15_000 },
  );
}

/** The left column: the calendars and the people. */
const side = () => {
  const found = document.querySelector<HTMLElement>('aside[aria-label="Calendários e pessoas"]');
  if (!found) throw new Error("no left column");
  return found;
};

afterEach(cleanup);

// The month draws some hundreds of elements: a busy machine takes seconds for each screen.
describe("the Agenda in calendars", { timeout: 60_000 }, () => {
  it("draws every calendar on its day, and moves between the month's days by the arrows", async () => {
    render(<Screen />);
    // The hearing, the task and the publication of the 12th; the fatal deadline on the 23rd.
    const twelfth = await monthDay(/12 de novembro: 3 itens/);
    expect(twelfth.getAttribute("tabindex")).toBe("0");
    await monthDay(/23 de novembro: 1 item/);
    fireEvent.keyDown(twelfth, { key: "ArrowRight" });
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/13 de novembro/);
    fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown" });
    expect(document.activeElement?.getAttribute("aria-label")).toMatch(/20 de novembro/);
  });

  it("says the days with no deadline in a band: a national holiday, and a court of the firm's lawsuits only", async () => {
    render(<Screen />);
    await monthDay(/12 de novembro/);
    expect(screen.getAllByText("Proclamação da República: feriado nacional").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Expediente suspenso: sem expediente no TJGO").length).toBeGreaterThan(0);
    // The TJSP holds no lawsuit of the firm.
    expect(screen.queryByText(/Ponto facultativo/)).toBeNull();
  });

  it("hides a person's own items when the person is switched off", async () => {
    render(<Screen place={{ peopleOff: [ANA] }} />);
    // Ana's hearing leaves; the task (Caio's) and the publication (the firm's) stay.
    await monthDay(/12 de novembro: 2 itens/);
  });

  it("keeps the firm's items whoever is switched off", async () => {
    render(<Screen place={{ peopleOff: [ANA, CAIO] }} />);
    // A deadline is the whole firm's: it stays on its day; the publication too.
    await monthDay(/23 de novembro: 1 item/);
    await monthDay(/12 de novembro: 1 item/);
  });

  it("switches a calendar or a person in the address, never as a step of the history", async () => {
    const onPlace = vi.fn();
    render(<Screen onPlace={onPlace} />);
    await monthDay(/12 de novembro/);
    fireEvent.click(within(side()).getByRole("button", { name: "Publicações" }));
    expect(onPlace).toHaveBeenLastCalledWith(expect.objectContaining({ calendarsOff: ["publicacoes"] }), "replace");
    const caio = within(side()).getByRole("button", { name: "Caio Rocha" });
    expect(caio.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(caio);
    expect(onPlace).toHaveBeenLastCalledWith(expect.objectContaining({ peopleOff: [CAIO] }), "replace");
    expect(within(side()).getByRole("button", { name: "Ana Lima (você)" })).toBeTruthy();
  });

  it("draws a calendar switched off with its mark empty, and nothing of it on the days", async () => {
    render(<Screen place={{ calendarsOff: ["publicacoes", "tarefas"] }} />);
    await monthDay(/12 de novembro: 1 item/);
    expect(within(side()).getByRole("button", { name: "Publicações" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("opens a day whole: each item with what is said of it and the way to its case", async () => {
    render(<Screen />);
    fireEvent.click(await monthDay(/12 de novembro/));
    const panel = await screen.findByRole("dialog", {}, { timeout: 15_000 });
    expect(within(panel).getByText(/10:00 · Audiência de conciliação · #13/)).toBeTruthy();
    expect(within(panel).getByText(/Por videoconferência · Vai Ana Lima/)).toBeTruthy();
    expect(within(panel).getByText(/Espera a leitura · TJGO · 1000304-79\.2099\.8\.09\.0100/)).toBeTruthy();
    const cases = within(panel).getAllByRole("link", { name: "Abrir o caso" });
    expect(cases.map((link) => link.getAttribute("href"))).toEqual(["/casos/c2", "/casos/c2"]);
    // A publication of no case yet leads to the publications; a task to its own panel on the board.
    expect(within(panel).getByRole("link", { name: "Ver nas publicações" }).getAttribute("href")).toBe("/publicacoes");
    expect(within(panel).getByRole("link", { name: "Abrir a tarefa" }).getAttribute("href")).toBe("/tarefas?tarefa=t1");
  });

  it("draws a meeting with a lawyer in its calendar, leading to its card on the case (0352)", async () => {
    const onPlace = vi.fn();
    render(<Screen onPlace={onPlace} />);
    const seventeenth = await monthDay(/17 de novembro: 1 item/);
    fireEvent.click(within(side()).getByRole("button", { name: "Reuniões" }));
    expect(onPlace).toHaveBeenLastCalledWith(expect.objectContaining({ calendarsOff: ["reunioes"] }), "replace");
    fireEvent.click(seventeenth);
    const panel = await screen.findByRole("dialog", {}, { timeout: 15_000 });
    expect(within(panel).getByText("Reuniões")).toBeTruthy();
    expect(within(panel).getByText("14:00 às 14:30 · Reunião com Lúcia Andrade · #14")).toBeTruthy();
    expect(
      within(panel).getByText("No escritório · Com Caio Rocha · O caso fica parado até ela · Marcada pelo ONE"),
    ).toBeTruthy();
    expect(within(panel).getByRole("link", { name: "Ver a reunião no caso" }).getAttribute("href")).toBe(
      "/casos/c3#case-meeting",
    );
  });

  it("hides a meeting with its lawyer switched off", async () => {
    render(<Screen place={{ peopleOff: [CAIO] }} />);
    await monthDay(/17 de novembro: nada/);
  });

  it("marks a fatal deadline whose day passed in the tone of risk, and only that", async () => {
    render(<Screen />);
    await monthDay(/23 de novembro: 1 item/);
    expect(document.querySelector(".bg-error")).toBeNull();
    cleanup();
    render(<Screen today="2026-11-25" />);
    fireEvent.click(await monthDay(/23 de novembro: 1 item/));
    const panel = await screen.findByRole("dialog", {}, { timeout: 15_000 });
    expect(within(panel).getByText("Venceu")).toBeTruthy();
    expect(document.querySelectorAll(".bg-error").length).toBeGreaterThan(0);
  });

  it("puts the hearings in the hours of the week and the rest in the whole day", async () => {
    render(<Screen place={{ mode: "semana" }} />);
    expect((await screen.findAllByText("O dia todo", {}, { timeout: 15_000 })).length).toBe(1);
    expect(screen.getAllByText(/10:00 · Audiência de conciliação · #13/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Separar as provas · #13").length).toBeGreaterThan(0);
    // No line of now is red: the week is not today's.
    expect(document.querySelector(".bg-error")).toBeNull();
  });

  it("offers in Adicionar only what the person may add", async () => {
    render(<Screen adds={["task"]} />);
    await monthDay(/12 de novembro/);
    fireEvent.click(within(side()).getByRole("button", { name: "Adicionar" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: "Prazo de um caso" })).toBeNull();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Tarefa" }));
    expect(await screen.findByRole("dialog", { name: "task" })).toBeTruthy();
  });

  it("shows no Adicionar to who may add nothing", async () => {
    render(<Screen adds={[]} />);
    await monthDay(/12 de novembro/);
    expect(within(side()).queryByRole("button", { name: "Adicionar" })).toBeNull();
  });
});
