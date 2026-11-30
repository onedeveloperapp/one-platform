import type { CaseFiling } from "../case-types";
import FilingByOne from "./filing-by-one";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@flyee/content/messages/pt-BR.json";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// What the lawyer does for ONE's filing on a court's screen is done on the case's card, never on another page (the
// audit of /protocolo, 2026-11-30, where "Ver em Protocolo" sent the lawyer away for each): the batch of this action
// approved here, the court's code typed here, ONE's first filing in a system confirmed here. Every name here is
// invented.

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
const actions = vi.hoisted(() => ({
  approveFilingBatch: vi.fn(),
  giveBatchCode: vi.fn(),
  confirmFilingSubmission: vi.fn(),
  openBatchSummary: vi.fn(),
  readMyFilingWays: vi.fn(),
}));
vi.mock("@/lib/filing-ways/actions", () => actions);

const VIEWER = "u0000000-0000-4000-8000-000000000001";
const COLLEAGUE = "u0000000-0000-4000-8000-000000000002";
const PACKAGE = "p0000000-0000-4000-8000-000000000001";
const SUBMISSION = "s0000000-0000-4000-8000-000000000001";
const BATCH = "b0000000-0000-4000-8000-000000000001";

const screenOf = (way: "browser" | "extension") => ({
  key: "eproc-tjsp",
  name: "eproc do TJSP",
  ways: ["browser", "extension"],
  firmWay: "browser",
  lawyers: [{ userId: VIEWER, way }],
  viewerId: VIEWER,
});

/** A package ready at the eproc of TJSP, which the court has no channel for: ONE files it on its screen. */
const ready = (way: "browser" | "extension" = "browser") =>
  ({
    id: PACKAGE,
    proceedingId: "l1",
    status: "ready",
    blocker: null,
    held: null,
    signature: { viewerSigns: true },
    byOne: { channel: null, blocker: "no_channel", mode: "auto", submission: null, screen: screenOf(way) },
  }) as unknown as CaseFiling;

/** The same package in a batch of `person`'s, the batch in `status`, its filing in `sub`. */
const inBatch = (input: {
  status: "approved" | "running" | "awaiting_code" | "awaiting_confirmation";
  sub: "owed" | "claimed" | "confirming";
  person?: string;
  way?: "browser" | "extension";
  summary?: string | null;
}) =>
  ({
    ...ready(input.way),
    byOne: {
      channel: null,
      blocker: "no_channel",
      mode: "auto",
      screen: screenOf(input.way ?? "browser"),
      submission: {
        id: SUBMISSION,
        status: input.sub,
        channel: input.way ?? "browser",
        protocol: null,
        caseNumber: null,
        message: null,
        error: null,
        attempts: 0,
        retryAfter: null,
        filedAt: null,
        requested: true,
      },
      batch: {
        id: BATCH,
        status: input.status,
        way: input.way ?? "browser",
        personId: input.person ?? VIEWER,
        codeKind: "app",
        summaryFileId: input.summary ?? null,
      },
    },
  }) as unknown as CaseFiling;

function Card({ filing, onChanged = () => undefined }: { filing: CaseFiling; onChanged?: () => void }) {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={messages} timeZone="America/Sao_Paulo">
      <FilingByOne
        filing={filing}
        systemName="eproc do TJSP"
        mayAct
        mayDecide={false}
        busy={false}
        nameOf={(id) => (id === COLLEAGUE ? "Caio Prado" : "Ana Souza")}
        onRequest={() => undefined}
        onRetry={() => undefined}
        onChanged={onChanged}
      />
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the batch of an action, approved on its case", () => {
  it("approves this action alone, in place, and reads the case again once the lawyer saw what came of it", async () => {
    actions.approveFilingBatch.mockResolvedValue({ ok: true, code: "approved", value: BATCH, skipped: [] });
    const onChanged = vi.fn();
    render(<Card filing={ready()} onChanged={onChanged} />);
    expect(screen.getByText(/quando você aprovar/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Ver em Protocolo" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Protocolar" }));
    const dialog = await screen.findByRole("dialog", { name: "Protocolar no eproc do TJSP" });
    expect(dialog.textContent).toMatch(/protocola esta ação/);
    // One action: nothing to mark.
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Aprovar e protocolar" }));

    await screen.findByText("Lote aprovado: 1 ação");
    expect(actions.approveFilingBatch).toHaveBeenCalledWith("eproc-tjsp", [PACKAGE]);
    expect(onChanged).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Entendi" }));
    expect(onChanged).toHaveBeenCalledTimes(1);
  });
});

describe("whose turn the batch of an action is, answered on its case", () => {
  it("asks the batch's lawyer the court's code here, and sends it", async () => {
    actions.giveBatchCode.mockResolvedValue({ ok: true, code: "given" });
    render(<Card filing={inBatch({ status: "awaiting_code", sub: "owed" })} />);
    expect(screen.getByText(/pediu o código do seu aplicativo/)).toBeTruthy();
    const send = screen.getByRole("button", { name: "Enviar o código" }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "12 34 56" } });
    fireEvent.click(send);
    await waitFor(() => expect(actions.giveBatchCode).toHaveBeenCalledWith(BATCH, "123456"));
    expect(screen.queryByRole("link", { name: "Ver em Protocolo" })).toBeNull();
  });

  it("says the court's refusal of the code in its own words, beside the field", async () => {
    actions.giveBatchCode.mockResolvedValue({ ok: false, code: "invalid_code" });
    render(<Card filing={inBatch({ status: "awaiting_code", sub: "owed" })} />);
    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar o código" }));
    expect(await screen.findByText("Digite o código como aparece, só letras e números.")).toBeTruthy();
  });

  it("tells a colleague whose code it is, and asks them nothing", () => {
    render(<Card filing={inBatch({ status: "awaiting_code", sub: "owed", person: COLLEAGUE })} />);
    expect(screen.getByText(/Esperando Caio Prado digitar o código/)).toBeTruthy();
    expect(screen.queryByLabelText("Código")).toBeNull();
  });

  it("shows the court's screen ONE kept and confirms ONE's first filing here", async () => {
    actions.confirmFilingSubmission.mockResolvedValue({ ok: true, code: "confirmed" });
    actions.openBatchSummary.mockResolvedValue({ ok: true, code: "link", value: "https://arquivos.invalid/tela.png" });
    render(<Card filing={inBatch({ status: "awaiting_confirmation", sub: "confirming", summary: "f1" })} />);
    expect(screen.getByText(/primeiro protocolo do ONE no eproc do TJSP/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ver a tela do tribunal" }));
    expect(await screen.findByRole("img", { name: /eproc do TJSP/ })).toBeTruthy();
    expect(actions.openBatchSummary).toHaveBeenCalledWith(SUBMISSION);
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e protocolar" }));
    await waitFor(() => expect(actions.confirmFilingSubmission).toHaveBeenCalledWith(SUBMISSION));
  });

  it("leads to /protocolo only for a batch held at another case's filing, where that one is confirmed", () => {
    render(<Card filing={inBatch({ status: "awaiting_confirmation", sub: "owed" })} />);
    expect(screen.getByText(/em outro caso/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver em Protocolo" }).getAttribute("href")).toBe("/protocolo");
    expect(screen.queryByRole("button", { name: "Confirmar e protocolar" })).toBeNull();
  });

  it("tells the lawyer to open the court's system with the extension, and a colleague whose turn it is", () => {
    render(<Card filing={inBatch({ status: "approved", sub: "owed", way: "extension" })} />);
    expect(screen.getByText(/Abra o eproc do TJSP no Chrome/)).toBeTruthy();
    cleanup();
    render(<Card filing={inBatch({ status: "approved", sub: "owed", way: "extension", person: COLLEAGUE })} />);
    expect(screen.getByText(/Esperando Caio Prado abrir o eproc do TJSP com a extensão/)).toBeTruthy();
  });

  it("says ONE's work while ONE files, with nothing to answer", () => {
    render(<Card filing={inBatch({ status: "running", sub: "claimed" })} />);
    expect(screen.getByText("O ONE está protocolando esta ação no eproc do TJSP.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
