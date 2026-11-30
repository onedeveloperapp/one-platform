import FilingQueueView, { type FilingQueueState } from "./filing-queue-view";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { QueuedFiling } from "@/lib/cases/filing-facts";
import type { BatchView } from "@/lib/filing-ways/batches";
import messages from "@flyee/content/messages/pt-BR.json";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The audit of /protocolo (2026-11-30): a package ONE files is said with ONE, never ready to file, and one ONE filed
// with no number says its receipt is owed; what the lawyer does for a batch here (the court's code, the confirmation,
// the stop) is said in place the moment it is written; the page follows the database by its mark. Every name here is
// invented.

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/protocolo",
}));
const actions = vi.hoisted(() => ({
  approveFilingBatch: vi.fn(),
  giveBatchCode: vi.fn(),
  confirmFilingSubmission: vi.fn(),
  openBatchSummary: vi.fn(),
  stopFilingBatch: vi.fn(),
  readMyFilingWays: vi.fn(),
}));
vi.mock("@/lib/filing-ways/actions", () => actions);
const pulse = vi.hoisted(() => ({ readFilingPulse: vi.fn() }));
vi.mock("@/lib/filing-ways/pulse-read", () => pulse);

const VIEWER = "u0000000-0000-4000-8000-000000000001";
const FIRM = "f0000000-0000-4000-8000-000000000001";

const row = (patch: Partial<QueuedFiling> & { id: string }): QueuedFiling => ({
  caseId: `case-${patch.id}`,
  caseSeq: 12,
  client: "Mariana Teste de Oliveira",
  court: "TJSP",
  system: "eproc",
  kind: "juizado",
  comarca: "São Paulo",
  status: "ready",
  files: 4,
  requestedLabel: "29 nov., 10:00",
  requestedAt: "2026-11-29T13:00:00+00:00",
  blocker: null,
  atCourt: false,
  oneFiling: null,
  signature: null,
  ...patch,
});

const batchOf = (status: BatchView["status"]): BatchView => ({
  id: "b0000000-0000-4000-8000-000000000001",
  systemKey: "eproc-tjsp",
  systemName: "eproc do TJSP",
  way: "browser",
  status,
  personId: VIEWER,
  personName: "Ana Souza",
  codeKind: "app",
  submissions: [{ id: "s1", packageId: "p2", caseId: "case-2", status: "owed", summaryFileId: null }],
});

const stateOf = (rows: QueuedFiling[], batches: BatchView[] = []): FilingQueueState => ({
  kind: "ready",
  firm: "Lima Advogados",
  firmId: FIRM,
  pulse: "a".repeat(32),
  batches: { viewerId: VIEWER, batches, stopped: [], eligible: [], unchosen: [] },
  rows,
  truncated: false,
  cloudSigning: false,
  lawyer: true,
  scope: { modules: [], current: null },
  view: "todos",
});

function Page({ state }: { state: FilingQueueState }) {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={messages} timeZone="America/Sao_Paulo">
      <FilingQueueView state={state} />
    </NextIntlClientProvider>
  );
}

/** The line of a package in the list, by its client. */
const lineOf = (client: string) => screen.getByText(new RegExp(client)).closest("li") as HTMLElement;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the filing queue says what ONE files, never as ready to file", () => {
  it("says with ONE the package ONE files, and owes the receipt of one ONE filed with no number", () => {
    pulse.readFilingPulse.mockResolvedValue("a".repeat(32));
    render(
      <Page
        state={stateOf([
          row({ id: "1", client: "Cliente Pronto" }),
          row({ id: "2", client: "Cliente do Lote", oneFiling: "working" }),
          row({ id: "3", client: "Cliente Sem Numero", oneFiling: "filed" }),
        ])}
      />,
    );
    const ready = lineOf("Cliente Pronto");
    expect(within(ready).getByText("Pronto para protocolar")).toBeTruthy();
    const withOne = lineOf("Cliente do Lote");
    expect(within(withOne).getByText("O ONE protocola")).toBeTruthy();
    expect(within(withOne).queryByText("Pronto para protocolar")).toBeNull();
    // Opening its case is no call to act: the button is outlined, as for any package nobody files now.
    expect(within(withOne).getByRole("link", { name: "Abrir o caso" }).className).toMatch(/outlined/);
    const filed = lineOf("Cliente Sem Numero");
    expect(within(filed).getByText("Falta o recibo")).toBeTruthy();
    expect(within(filed).getByRole("link", { name: "Abrir o caso" }).className).toMatch(/contained/);
    // The card of the packages ready counts the one nobody took.
    const card = screen.getByRole("button", { name: /Prontos para protocolar/ });
    expect(card.textContent).toMatch(/1/);
    // The page says when it last knew it was current.
    expect(screen.getByText(/esta tela se atualiza sozinha/)).toBeTruthy();
  });

  it("reads itself again when the mark of what it shows moves", async () => {
    pulse.readFilingPulse.mockResolvedValue("b".repeat(32));
    render(<Page state={stateOf([row({ id: "1" })])} />);
    // In front of the person again: the page asks its mark at once.
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(pulse.readFilingPulse).toHaveBeenCalledWith(FIRM);
  });
});

describe("what the lawyer does for a batch is said where they did it", () => {
  it("says the code was sent, at once, and asks it no more", async () => {
    pulse.readFilingPulse.mockResolvedValue("a".repeat(32));
    actions.giveBatchCode.mockResolvedValue({ ok: true, code: "given" });
    render(<Page state={stateOf([row({ id: "2", oneFiling: "working" })], [batchOf("awaiting_code")])} />);
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar o código" }));
    expect(await screen.findByText(/Código enviado às \d\d:\d\d\. O ONE segue no eproc do TJSP\./)).toBeTruthy();
    expect(screen.queryByLabelText("Código")).toBeNull();
    expect(router.refresh).toHaveBeenCalled();
  });

  it("says the batch was stopped, though its line leaves with it", async () => {
    pulse.readFilingPulse.mockResolvedValue("a".repeat(32));
    actions.stopFilingBatch.mockResolvedValue({ ok: true, code: "stopped" });
    const { rerender } = render(
      <Page state={stateOf([row({ id: "2", oneFiling: "working" })], [batchOf("running")])} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Parar o lote" }));
    const dialog = await screen.findByRole("dialog");
    // No reason is asked: the stop records its own audit event, and a reason typed here went nowhere.
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Parar o lote" }));
    // The page read again: the batch is gone, and what never went is back to approve.
    await waitFor(() => expect(actions.stopFilingBatch).toHaveBeenCalled());
    rerender(<Page state={stateOf([row({ id: "2" })], [])} />);
    expect(await screen.findByText(/Lote do eproc do TJSP parado às \d\d:\d\d/)).toBeTruthy();
  });
});
