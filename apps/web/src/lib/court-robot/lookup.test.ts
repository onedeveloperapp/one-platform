import { describe, expect, it } from "vitest";

import type { MappedField, MappedScreen } from "@/lib/court-extension/capture";
import {
  checkLookupPlan,
  cnjValid,
  findLawsuit,
  LIST_WITHOUT,
  lookupFactsOf,
  type LookupPlan,
  type LookupPlanInput,
  mayPressInLookup,
  NEVER_IN_LOOKUP,
  readLookupPlan,
  runLookup,
  type ToFind,
} from "@/lib/court-robot/lookup";
import type { Target } from "@/lib/court-robot/plan";
import type { ScreenDriver } from "@/lib/court-robot/runner";

// Every person and number here is invented: the lawsuits are of 2099, and the CPF is one every manual uses.

const TO_FIND: ToFind = {
  lookup_id: "l1",
  claim: 1,
  submission_id: "s1",
  system_key: "pje-tjrj",
  case_seq: 19,
  kind: "juizado",
  court: "TJSP",
  court_state: "SP",
  cnj_segment: "8",
  cnj_code: "26",
  comarca: "São Paulo",
  sent_at: "2026-11-27T19:50:24Z",
  claimants: [{ name: "Cliente Um de Teste", cpf: "529.982.247-25" }],
  defendant: { name: "COMPANHIA AEREA DE TESTE SA", airline: "ZZ" },
  lawyer: { uf: "SP", number: "31401" },
};
const NOW = new Date("2026-11-29T13:00:00Z");
const FACTS = lookupFactsOf(TO_FIND, NOW);
const NUMBER = "31400011020998260100";
const FORMATTED = "3140001-10.2099.8.26.0100";

describe("what a lookup looks for", () => {
  it("types the claimant's CPF and name and the lawyer's registration, never showing them to the AI", () => {
    expect(FACTS.values["consulta.cpf"]).toBe("52998224725");
    expect(FACTS.values["consulta.nome"]).toBe("Cliente Um de Teste");
    expect(FACTS.values["consulta.desde"]).toBe("27/11/2026");
    expect(FACTS.values["consulta.ate"]).toBe("29/11/2026");
    expect(FACTS.values["consulta.vazio"]).toBe("");
    const shown = new Map(FACTS.fatos.map((fact) => [fact.chave, fact]));
    expect(shown.get("consulta.cpf")).toEqual({ chave: "consulta.cpf", descricao: "CPF do autor, só os números" });
    expect(shown.get("consulta.nome")?.valor).toBeUndefined();
    expect(shown.get("consulta.oab")?.valor).toBeUndefined();
    expect(shown.get("consulta.desde")?.valor).toBe("27/11/2026");
    expect(FACTS.match).toEqual({
      segment: "8",
      code: "26",
      sentDay: "2026-11-27",
      names: ["Cliente Um de Teste"],
      cpfs: ["52998224725"],
    });
  });

  it("checks a lawsuit's number by its check digits", () => {
    expect(cnjValid(NUMBER)).toBe(true);
    expect(cnjValid("31400011120998260100")).toBe(false);
    expect(cnjValid("123")).toBe(false);
  });
});

describe("the lawsuit on the court's list", () => {
  const row = (number: string, day: string, names: string) => `PJEC ${number} | ${day} | ${names} X COMPANHIA AEREA`;

  it("is the number of the court beside the claimant, from the day the filing went", () => {
    expect(findLawsuit([row(FORMATTED, "27/11/2026 16:48", "CLIENTE UM DE TESTE")], FACTS.match)).toEqual({
      kind: "found",
      number: NUMBER,
      row: `PJEC ${FORMATTED} | 27/11/2026 16:48 | CLIENTE UM DE TESTE X COMPANHIA AEREA`,
      day: "2026-11-27",
    });
    // Twenty digits with no mask, and a name whose middle the list cuts.
    expect(findLawsuit([row(NUMBER, "28/11/2026", "CLIENTE U. DE TESTE")], FACTS.match)).toMatchObject({
      kind: "found",
      number: NUMBER,
      day: "2026-11-28",
    });
    // The CPF beside it.
    expect(findLawsuit([`${FORMATTED} · 529.982.247-25`], FACTS.match)).toMatchObject({ kind: "found", day: null });
  });

  it("is never another court's, an older lawsuit of the same client, another person's or a number that does not check", () => {
    const tjrj = "3140005-48.2099.8.19.0001";
    expect(findLawsuit([row(tjrj, "27/11/2026", "CLIENTE UM DE TESTE")], FACTS.match)).toEqual({ kind: "none" });
    expect(findLawsuit([row(FORMATTED, "10/03/2026", "CLIENTE UM DE TESTE")], FACTS.match)).toEqual({ kind: "none" });
    expect(findLawsuit([row(FORMATTED, "27/11/2026", "OUTRA PESSOA")], FACTS.match)).toEqual({ kind: "none" });
    expect(findLawsuit([row("3140001-11.2099.8.26.0100", "27/11/2026", "CLIENTE UM DE TESTE")], FACTS.match)).toEqual({
      kind: "none",
    });
    expect(findLawsuit([], FACTS.match)).toEqual({ kind: "none" });
  });

  it("takes nothing when two lawsuits of the claimant fit", () => {
    const other = "3140002-92.2099.8.26.0100";
    expect(
      findLawsuit(
        [row(FORMATTED, "27/11/2026", "CLIENTE UM DE TESTE"), row(other, "28/11/2026", "CLIENTE UM DE TESTE")],
        FACTS.match,
      ),
    ).toEqual({ kind: "several", numbers: [NUMBER, "31400029220998260100"] });
  });
});

// ---------- A stand-in PJe: its panel, its search of lawsuits and the list, kept in memory ----------

const field = (
  kind: MappedField["kind"],
  id: string,
  label: string,
  extra: Partial<MappedField> = {},
): MappedField => ({
  kind,
  type: kind === "input" ? "text" : null,
  id,
  name: id,
  label,
  required: false,
  disabled: false,
  readOnly: false,
  visible: true,
  options: null,
  optionCount: null,
  selector: `#${id}`,
  index: 0,
  ...extra,
});

const target = (id: string) => `0|#${id}|0`;

class StandInPje implements ScreenDriver {
  screen: "panel" | "search" = "panel";
  values = new Map<string, string>();
  clicks: string[] = [];
  searches: { cpf: string; name: string }[] = [];
  /** What the court's list shows after a search by the CPF, and by the name. */
  constructor(readonly found: { cpf: string[]; name: string[] }) {}

  async capture(): Promise<MappedScreen[]> {
    const fields =
      this.screen === "panel"
        ? [
            field("link", "processo", "Processo"),
            field("link", "pesquisar", "Pesquisar"),
            field("link", "novo", "Novo processo"),
            field("link", "rascunhos", "Não protocolado"),
          ]
        : [
            field("input", "cpf", "CPF/CNPJ da parte"),
            field("input", "nome", "Nome da parte"),
            field("input", "de", "Data da autuação de"),
            field("input", "ate", "até"),
            field("button", "buscar", "Pesquisar"),
          ];
    return [
      {
        system: "pje-tjrj",
        host: "tjrj.pje.jus.br",
        path:
          this.screen === "panel"
            ? "/1g/Painel/painel_usuario/advogado.seam"
            : "/1g/Processo/ConsultaProcesso/listView.seam",
        params: {},
        title: "PJe",
        headings: [this.screen === "panel" ? "Painel do representante processual" : "Consulta processos"],
        fields,
        tables: [],
        capturedAt: "2026-11-29T13:00:00.000Z",
      },
    ];
  }
  async text() {
    return "";
  }
  async rows() {
    const last = this.searches[this.searches.length - 1];
    if (!last) return [];
    return last.cpf ? this.found.cpf : this.found.name;
  }
  async fill(where: Target, value: string) {
    this.values.set(where.selector, value);
    return true;
  }
  async select() {
    return true;
  }
  async check() {
    return true;
  }
  async click(where: Target) {
    this.clicks.push(where.selector);
    if (where.selector === "#pesquisar") this.screen = "search";
    if (where.selector === "#buscar") {
      this.searches.push({ cpf: this.values.get("#cpf") ?? "", name: this.values.get("#nome") ?? "" });
    }
    return true;
  }
  async upload() {
    return false;
  }
  async settle() {}
}

/** The AI as the instructions ask it: to the search, by the CPF, then by the name once the CPF found nothing. */
function standInAi(onPanel: LookupPlan["acoes"] = [{ fazer: "clicar", alvo: target("pesquisar") }]) {
  const seen: LookupPlanInput[] = [];
  const planner = async (input: LookupPlanInput): Promise<LookupPlan> => {
    seen.push(input);
    const heading = input.tela[0]?.headings[0] ?? "";
    if (heading.startsWith("Painel")) {
      return { tela: { tipo: "navegacao", titulo: heading }, acoes: onPanel, pronto: true, pergunta: "" };
    }
    const lists = input.feito.filter((item) => item.resultado === LIST_WITHOUT).length;
    const searched = input.feito.some((item) => item.acao.alvo === target("buscar") && item.resultado === "ok");
    if (!searched) {
      return {
        tela: { tipo: "busca", titulo: heading },
        acoes: [
          { fazer: "preencher", alvo: target("cpf"), fato: "consulta.cpf" },
          { fazer: "preencher", alvo: target("de"), fato: "consulta.desde" },
          { fazer: "preencher", alvo: target("ate"), fato: "consulta.ate" },
          { fazer: "clicar", alvo: target("buscar") },
          { fazer: "esperar", alvo: "" },
        ],
        pronto: true,
        pergunta: "",
      };
    }
    if (lists === 1) {
      return {
        tela: { tipo: "lista", titulo: heading },
        acoes: [
          { fazer: "preencher", alvo: target("cpf"), fato: "consulta.vazio" },
          { fazer: "preencher", alvo: target("nome"), fato: "consulta.nome" },
          { fazer: "clicar", alvo: target("buscar") },
          { fazer: "esperar", alvo: "" },
        ],
        pronto: true,
        pergunta: "",
      };
    }
    return { tela: { tipo: "lista", titulo: heading }, acoes: [], pronto: true, pergunta: "" };
  };
  return { planner, seen };
}

describe("a lookup in the court's system", () => {
  const ROW = `PJEC ${FORMATTED} | 27/11/2026 16:48 | CLIENTE UM DE TESTE X COMPANHIA AEREA DE TESTE SA`;

  it("goes to the search, searches by the claimant's CPF and reads the number on the list itself", async () => {
    const court = new StandInPje({ cpf: [ROW], name: [] });
    const ai = standInAi();
    const run = await runLookup({ driver: court, planner: ai.planner, system: "PJe do TJRJ", facts: FACTS });
    expect(run.outcome).toEqual({ kind: "found", number: NUMBER, row: ROW, day: "2026-11-27" });
    expect(court.searches).toEqual([{ cpf: "52998224725", name: "" }]);
    // The AI never saw the CPF, nor a row of the list.
    expect(JSON.stringify(ai.seen)).not.toContain("52998224725");
    expect(JSON.stringify(ai.seen)).not.toContain(FORMATTED);
  });

  it("searches once more by the name when the CPF finds nothing, and then says it was not found", async () => {
    const court = new StandInPje({ cpf: [], name: [] });
    const run = await runLookup({ driver: court, planner: standInAi().planner, system: "PJe do TJRJ", facts: FACTS });
    expect(run.outcome).toEqual({ kind: "not_found" });
    expect(court.searches).toEqual([
      { cpf: "52998224725", name: "" },
      { cpf: "", name: "Cliente Um de Teste" },
    ]);
  });

  it("finds by the name what the CPF did not", async () => {
    const court = new StandInPje({ cpf: [], name: [ROW] });
    const run = await runLookup({ driver: court, planner: standInAi().planner, system: "PJe do TJRJ", facts: FACTS });
    expect(run.outcome).toMatchObject({ kind: "found", number: NUMBER });
  });

  it("never presses what sends, opens a lawsuit or a draft, whatever the AI says", async () => {
    const court = new StandInPje({ cpf: [ROW], name: [] });
    const ai = standInAi([
      { fazer: "clicar", alvo: target("novo") },
      { fazer: "clicar", alvo: target("rascunhos") },
      { fazer: "clicar", alvo: target("pesquisar") },
    ]);
    const run = await runLookup({ driver: court, planner: ai.planner, system: "PJe do TJRJ", facts: FACTS });
    expect(run.outcome.kind).toBe("found");
    expect(court.clicks).not.toContain("#novo");
    expect(court.clicks).not.toContain("#rascunhos");
  });

  it("presses only the menu, the search and the list's pages: never a ciência, an answer or a nameless press", () => {
    // one-4f's review (2026-11-29): opening an act among the PJe's "Expedientes", or its ciência, starts a deadline in
    // the lawyer's name (Lei 11.419/2006, art. 5º, § 1º); a list of what never to press had let these through.
    for (const words of [
      "Tomar ciência",
      "Dar ciência",
      "Ciência",
      "Expedientes",
      "Responder",
      "Responder expediente",
      "Visualizar ato",
      "Reenviar",
      "Encaminhar",
      "Transmitir",
      "Concluir",
      "Gravar",
      "Registrar",
      "Aceitar",
      "",
      "   ",
      "Protocolar",
      "Assinar documentos",
      "Novo processo",
      "Não protocolado",
      "Solicitar habilitação",
      "Aba Partes",
      "OK",
      "Painel",
    ]) {
      expect([words, mayPressInLookup(words)]).toEqual([words, false]);
    }
    for (const words of [
      "Pesquisar",
      "Processo",
      "Consulta processos",
      "Consultar processo",
      "Consulta processual",
      "Buscar",
      "Filtrar",
      "Limpar",
      "Próxima página",
      "»",
      "2",
      "Abrir menu",
      "ícone: lupa",
    ]) {
      expect([words, mayPressInLookup(words)]).toEqual([words, true]);
    }
    expect(NEVER_IN_LOOKUP.test("reenviar")).toBe(true);
  });

  it("asks the lawyer where the court asks the login, and goes on from there after their word", async () => {
    const court = new StandInPje({ cpf: [ROW], name: [] });
    let asked = 0;
    const login = async (): Promise<LookupPlan> => {
      asked += 1;
      return { tela: { tipo: "login", titulo: "Entrar" }, acoes: [], pronto: false, pergunta: "" };
    };
    const first = await runLookup({ driver: court, planner: login, system: "PJe do TJRJ", facts: FACTS });
    expect(first.outcome).toEqual({ kind: "login" });
    expect(asked).toBe(1);
    const then = await runLookup({
      driver: court,
      planner: standInAi().planner,
      system: "PJe do TJRJ",
      facts: FACTS,
      resume: first.state,
    });
    expect(then.outcome.kind).toBe("found");
  });
});

describe("the plan of a screen of the lookup", () => {
  const screen: MappedScreen[] = [
    {
      system: "pje-tjrj",
      host: "tjrj.pje.jus.br",
      path: "/1g/x",
      params: {},
      title: "PJe",
      headings: ["Consulta"],
      fields: [
        field("input", "senha", "Senha", { type: "password" }),
        field("input", "cpf", "CPF/CNPJ da parte"),
        field("button", "protocolar", "Protocolar"),
      ],
      tables: [],
      capturedAt: "2026-11-29T13:00:00.000Z",
    },
  ];

  it("refuses a credential, a fact the lookup does not have and a press that sends", () => {
    const { actions, problems } = checkLookupPlan(
      {
        tela: { tipo: "busca", titulo: "Consulta" },
        acoes: [
          { fazer: "preencher", alvo: target("senha"), fato: "consulta.cpf" },
          { fazer: "preencher", alvo: target("cpf"), fato: "autor.1.cpf" },
          { fazer: "clicar", alvo: target("protocolar") },
          { fazer: "preencher", alvo: target("cpf"), fato: "consulta.cpf" },
        ],
        pronto: true,
        pergunta: "",
      },
      screen,
      FACTS,
    );
    expect(problems).toEqual([
      { action: 0, code: "credential_field" },
      { action: 1, code: "unknown_fact" },
      { action: 2, code: "never_in_lookup" },
    ]);
    expect(actions).toEqual([{ fazer: "preencher", alvo: target("cpf"), fato: "consulta.cpf" }]);
  });

  it("reads only a plan of the lookup: no file, no kind of the filing", () => {
    expect(
      readLookupPlan({ tela: { tipo: "lista", titulo: "Resultado" }, acoes: [], pronto: true, pergunta: "" }),
    ).toEqual({ tela: { tipo: "lista", titulo: "Resultado" }, acoes: [], pronto: true, pergunta: "" });
    expect(
      readLookupPlan({
        tela: { tipo: "busca", titulo: "Consulta" },
        acoes: [{ fazer: "anexar", alvo: target("cpf"), arquivo: 1 }],
        pronto: true,
        pergunta: "",
      }),
    ).toBeNull();
    expect(
      readLookupPlan({ tela: { tipo: "recibo", titulo: "Recibo" }, acoes: [], pronto: true, pergunta: "" }),
    ).toBeNull();
  });

  it("chooses no list's line and ticks no box: it only types in a text field of the search", () => {
    const form: MappedScreen[] = [
      {
        ...screen[0]!,
        fields: [
          field("select", "acoes", "Ações", { options: [{ value: "1", text: "Dar ciência" }], optionCount: 1 }),
          field("input", "todos", "Selecionar todos", { type: "checkbox" }),
          field("button", "buscar", "Pesquisar"),
          field("input", "cpf", "CPF/CNPJ da parte"),
        ],
      },
    ];
    const { actions, problems } = checkLookupPlan(
      {
        tela: { tipo: "busca", titulo: "Consulta" },
        acoes: [
          { fazer: "escolher", alvo: target("acoes"), opcao: "1" },
          { fazer: "marcar", alvo: target("todos") },
          { fazer: "preencher", alvo: target("buscar"), fato: "consulta.cpf" },
          { fazer: "preencher", alvo: target("cpf"), fato: "consulta.cpf" },
          { fazer: "clicar", alvo: target("buscar") },
        ],
        pronto: true,
        pergunta: "",
      },
      form,
      FACTS,
    );
    expect(problems).toEqual([
      { action: 0, code: "never_in_lookup" },
      { action: 1, code: "never_in_lookup" },
      { action: 2, code: "never_in_lookup" },
    ]);
    expect(actions.map((action) => action.alvo)).toEqual([target("cpf"), target("buscar")]);
  });
});
