import { ExtensionLinkBox } from "./filing-way-form";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@flyee/content/messages/pt-BR.json";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// The lawyer's extension and their account (2026-11-27): the owner reinstalled the extension, which lost its link,
// while ONE still showed the old one as linked with only "Desligar", and found no way to a code. Every name is invented.

const begin = vi.fn(async () => ({ ok: true as const, code: "begun", value: "ABCD-2345" }));
const background = vi.fn(async (_link: string, on: boolean) => ({ ok: true as const, code: on ? "on" : "off" }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/filing-ways/actions", () => ({
  beginExtensionLink: () => begin(),
  endExtensionLink: vi.fn(async () => ({ ok: true, code: "ended" })),
  giveCourtLogin: vi.fn(),
  setFirmFilingWay: vi.fn(),
  setLawyerFilingWay: vi.fn(),
  setExtensionBackground: (link: string, on: boolean) => background(link, on),
}));

afterEach(() => {
  cleanup();
  begin.mockClear();
});

const show = (
  link: {
    id: string;
    label: string | null;
    linkedAt: string | null;
    lastSeenAt: string | null;
    version?: string | null;
    minimum?: string | null;
    background?: boolean;
  } | null,
) =>
  render(
    <NextIntlClientProvider locale="pt-BR" messages={messages}>
      <ExtensionLinkBox link={link} onChanged={() => undefined} />
    </NextIntlClientProvider>,
  );

describe("the extension's link, where the way is chosen", () => {
  it("offers a new code beside a linked extension, which the extension that types it replaces", async () => {
    show({ id: "l1", label: "Chrome do escritório", linkedAt: "2026-11-26T12:00:00Z", lastSeenAt: null });
    expect(screen.getByText("Extensão ligada à sua conta · Chrome do escritório")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Desligar" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ligar de novo" }));
    await waitFor(() => expect(screen.getByText("ABCD-2345")).toBeTruthy());
    expect(begin).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Extensão ligada à sua conta · Chrome do escritório")).toBeNull();
  });

  it("asks a code where no extension is linked, as before", () => {
    show(null);
    expect(screen.getByRole("button", { name: "Ligar a extensão" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Ligar de novo" })).toBeNull();
  });

  it("says an extension below the least version gets no work, with the steps that keep its link (0317)", () => {
    show({
      id: "l1",
      label: "Chrome",
      linkedAt: "2026-11-26T12:00:00Z",
      lastSeenAt: null,
      version: null,
      minimum: "0.6.0",
    });
    expect(screen.getByText(/anterior à 0.6.0, e o ONE não entrega mais lotes nem procuras a ela/)).toBeTruthy();
    expect(screen.getByText(/extraia na mesma pasta da primeira vez, substituindo os arquivos/)).toBeTruthy();
    expect(screen.getByText(/aperte o botão de recarregar/)).toBeTruthy();
    // An outdated extension looks nothing up alone: its switch waits for the update.
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("shows the version of an extension up to date, and lets the lawyer turn its lookups alone off (0317)", async () => {
    show({
      id: "l1",
      label: "Chrome",
      linkedAt: "2026-11-26T12:00:00Z",
      lastSeenAt: null,
      version: "0.6.0",
      minimum: "0.6.0",
      background: true,
    });
    expect(screen.getByText(/versão 0.6.0/)).toBeTruthy();
    const alone = screen.getByRole("switch", { name: /Procurar sozinha/ }) as HTMLInputElement;
    expect(alone.checked).toBe(true);
    fireEvent.click(alone);
    await waitFor(() => expect(background).toHaveBeenCalledWith("l1", false));
    expect(alone.checked).toBe(false);
  });
});
