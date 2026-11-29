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
