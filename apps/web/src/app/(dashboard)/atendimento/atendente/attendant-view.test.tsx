import type { AttendantState } from "./attendant-state";
import AttendantView from "./attendant-view";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import messages from "@flyee/content/messages/pt-BR.json";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

// The Atendente page (M7's round 3, item B), on a fixture: who the attendant is, its colleagues by area, the lawyers'
// hours said in one line, and the test phone, which answers with what ONE read under the answer.

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace }),
  usePathname: () => "/atendimento/atendente",
}));

const actions = vi.hoisted(() => ({
  setAttendantName: vi.fn(async () => ({ ok: true })),
  saveColleague: vi.fn(),
  removeColleague: vi.fn(),
  moveColleague: vi.fn(),
  setMeetingHours: vi.fn(),
  testAttendant: vi.fn(),
}));
vi.mock("@/lib/conversations/attendant-actions", () => actions);
vi.mock("@/lib/firm/personality-actions", () => ({
  approveFirmPersonality: vi.fn(),
  readFirmPersonality: vi.fn(async () => null),
  requestFirmPersonality: vi.fn(async () => ({ ok: false })),
}));
vi.mock("@/lib/areas/script-actions", () => ({
  copyAreaScript: vi.fn(),
  finishAreaDocumentUpload: vi.fn(),
  publishAreaScript: vi.fn(),
  readAreaScripts: vi.fn(async () => null),
  requestAreaScript: vi.fn(),
  startAreaDocumentUpload: vi.fn(),
  withdrawAreaScript: vi.fn(),
}));
vi.mock("@/lib/firm/message-actions", () => ({
  resetFirmMessage: vi.fn(),
  restoreFirmMessage: vi.fn(),
  saveFirmMessage: vi.fn(),
}));
vi.mock("@/lib/firm/autonomy-actions", () => ({ setFirmAutonomy: vi.fn() }));

const ready = (overrides: Partial<Extract<AttendantState, { kind: "ready" }>> = {}): AttendantState => ({
  kind: "ready",
  firm: "Souza Advogados",
  me: "u-ana",
  manages: true,
  decides: true,
  supportVisit: false,
  secondFactor: "ok",
  name: "Clara",
  number: "(62) 90000-0100",
  modules: [{ key: "direito-do-passageiro", name: "Direito do Passageiro" }],
  personality: null,
  areaScripts: null,
  colleagues: [
    {
      id: "c-1",
      name: "Renata Lins",
      oab: "OAB/GO 99.101",
      oabUf: "GO",
      oabNumber: "99101",
      city: "Goiânia",
      phone: "(62) 90000-0190",
      email: null,
      areas: ["familia"],
      referrals: 4,
    },
  ],
  referable: [
    { key: "criminal", name: "Criminal" },
    { key: "familia", name: "Família" },
  ],
  areaNames: { criminal: "Criminal", familia: "Família" },
  referrals: [],
  messages: [],
  messagesEditable: true,
  decisions: [],
  lawyers: [
    {
      userId: "u-ana",
      name: "Ana Souza",
      partner: true,
      minutes: 30,
      gap: 0,
      spans: [1, 3, 5].map((weekday) => ({ weekday, from: "14:00", to: "18:00" })),
      mode: "office",
      room: null,
    },
    {
      userId: "u-paulo",
      name: "Paulo Sena",
      partner: false,
      minutes: 30,
      gap: 0,
      spans: [],
      mode: "call",
      room: null,
    },
  ],
  office: { from: "08:00", to: "18:00", saturdays: false },
  officeAddress: true,
  testCases: [{ id: "case-41", seq: 41, client: "Lúcia" }],
  ...overrides,
});

function Screen({ state, tab = "perfil" }: { state: AttendantState; tab?: "perfil" | "areas" | "horarios" }) {
  return (
    <NextIntlClientProvider locale="pt-BR" messages={messages} timeZone="America/Sao_Paulo">
      <AttendantView state={state} tab={tab} />
    </NextIntlClientProvider>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the Atendente page", () => {
  it("says who the attendant is, and how it presents itself as the name is typed", async () => {
    render(<Screen state={ready()} />);
    expect(screen.getByRole("heading", { name: "Clara" })).toBeTruthy();
    expect(screen.getByText("assistente virtual do escritório Souza Advogados")).toBeTruthy();
    expect(screen.getByText("Atende no WhatsApp (62) 90000-0100")).toBeTruthy();
    expect(screen.getByText("1 área · 1 colega para indicar")).toBeTruthy();
    expect(screen.getByText("Oi, aqui é Clara, assistente virtual do escritório Souza Advogados.")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Nome do atendente (opcional)"), { target: { value: "Bia" } });
    expect(screen.getByText("Oi, aqui é Bia, assistente virtual do escritório Souza Advogados.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Salvar o nome" }));
    });
    expect(actions.setAttendantName).toHaveBeenCalledWith("Bia");
    expect(screen.getByText("Nome salvo. O atendente já se apresenta assim.")).toBeTruthy();
  });

  it("lists the colleagues by area, with their referrals, and the areas with none in one line", () => {
    render(<Screen state={ready()} tab="areas" />);
    expect(screen.getByText("Renata Lins")).toBeTruthy();
    expect(screen.getByText("OAB/GO 99.101 · Goiânia · (62) 90000-0190")).toBeTruthy();
    expect(screen.getByText("4 indicações")).toBeTruthy();
    expect(screen.getByText("Sem colega em Criminal: o ONE diz que o escritório não atende.")).toBeTruthy();
  });

  it("keeps a colleague of an area the firm attends now, said as no longer referred, and moves within an area", async () => {
    const tiago = {
      id: "c-2",
      name: "Tiago Moreira",
      oab: "OAB/DF 99.202",
      oabUf: "DF",
      oabNumber: "99202",
      city: "Brasília",
      phone: null,
      email: "tiago@exemplo.invalid",
      areas: ["familia", "trabalhista"],
      referrals: 0,
    };
    const base = ready();
    const colleagues = base.kind === "ready" ? [...(base.colleagues ?? []), tiago] : [];
    render(
      <Screen
        state={ready({
          colleagues,
          areaNames: { criminal: "Criminal", familia: "Família", trabalhista: "Trabalhista" },
        })}
        tab="areas"
      />,
    );
    expect(screen.getByRole("heading", { name: "Trabalhista" })).toBeTruthy();
    expect(
      screen.getByText("O escritório atende Trabalhista agora: o ONE não indica estes colegas para ela."),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Incluir colega" })).toBeTruthy();

    actions.moveColleague.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getAllByRole("button", { name: "Ações de Tiago Moreira" })[0]);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: /Subir/ }));
    });
    expect(actions.moveColleague).toHaveBeenCalledWith("c-2", "up", "familia");
  });

  it("says the areas could not be read, never that there are none", () => {
    render(<Screen state={ready({ referable: null })} tab="areas" />);
    expect(screen.getByText(/Não foi possível ler as áreas que o escritório atende agora/)).toBeTruthy();
    expect(screen.getByText("Renata Lins")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Incluir colega" }).hasAttribute("disabled")).toBe(true);
  });

  it("says each lawyer's week in one line, and who receives no meeting", () => {
    render(<Screen state={ready()} tab="horarios" />);
    expect(
      screen.getByText("Sociedade · seg, qua e sex, das 14h às 18h · reunião de 30 min, no escritório"),
    ).toBeTruthy();
    expect(screen.getByText("Advocacia · sem horário: o atendente não marca reunião")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mudar o horário de Ana Souza" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Dar horário a Paulo Sena" })).toBeTruthy();
  });

  it("answers on the test phone with what ONE read, and sends nothing else", async () => {
    actions.testAttendant.mockResolvedValue({
      ok: true,
      answer: {
        reply: "Boa tarde, aqui é Clara, assistente virtual do escritório Souza Advogados.",
        note: { key: "attendant-test-read-greet", values: {} },
        state: { greeted: true, asked: null, presented: true, team: false, triage: false },
      },
    });
    render(<Screen state={ready()} />);
    const phone = screen.getAllByRole("region", { name: "Celular de teste" })[0];
    fireEvent.change(within(phone).getByLabelText("Escreva como a pessoa"), { target: { value: "Boa tarde" } });
    await act(async () => {
      fireEvent.click(within(phone).getByRole("button", { name: "Enviar no teste" }));
    });
    expect(actions.testAttendant).toHaveBeenCalledWith({
      who: "new",
      lines: [{ from: "person", text: "Boa tarde" }],
      state: { greeted: false, asked: null, presented: false, team: false, triage: false },
    });
    expect(
      within(phone).getByText("Boa tarde, aqui é Clara, assistente virtual do escritório Souza Advogados."),
    ).toBeTruthy();
    expect(within(phone).getByText("O ONE leu: um cumprimento · respondeu e perguntou o assunto")).toBeTruthy();
  });

  it("shows no test phone to who does not manage the attendant", () => {
    render(<Screen state={ready({ manages: false, decides: false })} />);
    expect(screen.queryByRole("region", { name: "Celular de teste" })).toBeNull();
    expect((screen.getByLabelText("Nome do atendente (opcional)") as HTMLInputElement).disabled).toBe(true);
  });
});
