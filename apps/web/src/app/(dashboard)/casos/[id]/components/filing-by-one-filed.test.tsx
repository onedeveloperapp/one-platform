import type { CaseFiling } from "../case-types";
import FilingByOne from "./filing-by-one";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@flyee/content/messages/pt-BR.json";
import { cleanup, render, screen } from "@testing-library/react";

// What the card of the filing says once the court has the lawsuit: the number ONE read at the DJEN of a filing whose
// answer it never read (0313), and a protocol only when the court gave one (2026-11-29). Every number here is
// invented.

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/firm/filing-choice-dialog", () => ({ default: () => null }));
// The server's actions stand for themselves: nothing here writes.
vi.mock("@/lib/filing-ways/actions", () => ({
  approveFilingBatch: vi.fn(),
  giveBatchCode: vi.fn(),
  confirmFilingSubmission: vi.fn(),
  openBatchSummary: vi.fn(),
  readMyFilingWays: vi.fn(),
}));

/** A lawsuit the court took through a batch of the lawyer's extension, its submission as the database recorded it. */
const filingOf = (status: "filed" | "ready", submission: { protocol: string | null; error: string | null }) =>
  ({
    status,
    blocker: null,
    held: null,
    signature: { viewerSigns: true },
    byOne: {
      channel: null,
      blocker: "no_channel",
      mode: "auto",
      screen: null,
      submission: {
        id: "s1",
        status: "filed",
        channel: "extension",
        protocol: submission.protocol,
        caseNumber: status === "filed" ? "31300014820998260100" : null,
        message: null,
        error: submission.error,
        attempts: 1,
        retryAfter: null,
        filedAt: "2026-11-27T19:50:24Z",
        requested: false,
      },
    },
  }) as unknown as CaseFiling;

function Card({ filing }: { filing: CaseFiling }) {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={messages} timeZone="America/Sao_Paulo">
      <FilingByOne
        filing={filing}
        systemName="PJe do TJRJ"
        mayAct
        mayDecide={false}
        busy={false}
        nameOf={() => "Ana Souza"}
        onRequest={() => undefined}
        onRetry={() => undefined}
        onChanged={() => undefined}
      />
    </NextIntlClientProvider>
  );
}

afterEach(cleanup);

describe("the card of a lawsuit the court took", () => {
  it("says the number came from the DJEN when ONE read it there, and that ONE may err", () => {
    render(<Card filing={filingOf("filed", { protocol: null, error: "number_from_djen" })} />);
    expect(
      screen.getByText(/O PJe do TJRJ recebeu esta ação, e o ONE leu o número do processo no DJEN\./),
    ).toBeTruthy();
    expect(screen.getByText(/O ONE pode errar: confira o processo no PJe do TJRJ\./)).toBeTruthy();
  });

  it("names the court's protocol only when the court gave one", () => {
    render(<Card filing={filingOf("filed", { protocol: null, error: null })} />);
    expect(screen.getByText(/O ONE protocolou esta ação no PJe do TJRJ\./)).toBeTruthy();
    expect(screen.queryByText(/, protocolo/)).toBeNull();
    cleanup();
    render(<Card filing={filingOf("filed", { protocol: "2026112700001", error: null })} />);
    expect(screen.getByText(/O ONE protocolou esta ação no PJe do TJRJ, protocolo 2026112700001\./)).toBeTruthy();
  });

  it("asks the receipt of a lawsuit the court took with no number, with or without a protocol", () => {
    render(<Card filing={filingOf("ready", { protocol: null, error: "number_missing" })} />);
    expect(
      screen.getByText(
        /O PJe do TJRJ recebeu a ação do ONE, mas não devolveu o número do processo\. Anexe abaixo o recibo/,
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/\(protocolo/)).toBeNull();
  });
});

describe("the card of a lawsuit that may be at the court, and its lookup there (0314)", () => {
  /** A filing of the lawyer's extension sent with no answer read, its lookup as given, at a system of the extension. */
  const unknownOf = (
    lookup: { status: string; at: string } | null,
    ways: string[] = ["extension"],
    extension: "none" | "outdated" | "ready" | null = null,
  ) =>
    ({
      status: "ready",
      blocker: null,
      held: null,
      signature: { viewerSigns: true },
      byOne: {
        channel: null,
        blocker: "no_channel",
        mode: "auto",
        screen: { key: "pje-tjrj", name: "PJe do TJRJ", ways, firmWay: "extension", lawyers: [], viewerId: null },
        lookup,
        extension,
        submission: {
          id: "s1",
          status: "unknown",
          channel: "extension",
          protocol: null,
          caseNumber: null,
          message: null,
          error: "no_answer",
          attempts: 1,
          retryAfter: null,
          filedAt: null,
          requested: false,
        },
      },
    }) as unknown as CaseFiling;

  it("says the number and the receipt came from ONE's lookup at the court", () => {
    render(<Card filing={filingOf("filed", { protocol: null, error: "number_from_lookup" })} />);
    expect(
      screen.getByText(/O ONE achou esta ação no PJe do TJRJ e guardou o número do processo e o recibo\./),
    ).toBeTruthy();
  });

  it("says ONE looks it up with the extension's panel open, and then what it found", () => {
    render(<Card filing={unknownOf(null)} />);
    expect(screen.getByText(/O ONE procura esta ação no PJe do TJRJ quando um advogado da ação entra lá/)).toBeTruthy();
    cleanup();
    render(<Card filing={unknownOf({ status: "working", at: "2026-11-29T13:00:00Z" })} />);
    expect(screen.getByText(/O ONE está procurando esta ação no PJe do TJRJ\./)).toBeTruthy();
    cleanup();
    render(<Card filing={unknownOf({ status: "not_found", at: "2026-11-29T13:32:00Z" })} />);
    expect(
      screen.getByText(
        /O ONE procurou esta ação no PJe do TJRJ em 29\/11 às 10:32, e ela não apareceu na consulta do tribunal\./,
      ),
    ).toBeTruthy();
    cleanup();
    render(<Card filing={unknownOf({ status: "unclear", at: "2026-11-29T13:32:00Z" })} />);
    expect(
      screen.getByText(/mais de um processo parecido com esta ação\. Anexe abaixo o recibo do certo\./),
    ).toBeTruthy();
  });

  it("says nothing of a lookup where the system has no extension", () => {
    render(<Card filing={unknownOf(null, ["browser"])} />);
    expect(screen.queryByText(/procura esta ação/)).toBeNull();
  });

  it("tells the lawyer of the lawsuit what their own extension needs to look it up, or that it will (0317)", () => {
    render(<Card filing={unknownOf(null, ["extension"], "none")} />);
    expect(
      screen.getByText(/Instale e ligue a extensão do ONE, em Configurações, Protocolo nos tribunais/),
    ).toBeTruthy();
    cleanup();
    render(<Card filing={unknownOf(null, ["extension"], "outdated")} />);
    expect(screen.getByText(/Sua extensão do ONE está desatualizada e não recebe mais procuras/)).toBeTruthy();
    cleanup();
    render(<Card filing={unknownOf(null, ["extension"], "ready")} />);
    expect(screen.getByText(/Sua extensão do ONE procura esta ação no PJe do TJRJ quando você entra lá/)).toBeTruthy();
  });
});
