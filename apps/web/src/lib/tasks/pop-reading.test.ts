import { describe, expect, it } from "vitest";

import { readPopOutput } from "@/lib/tasks/pop-reading";

describe("a POP drafted from the firm's written procedure (0325)", () => {
  it("keeps each step with its day and who does it, as the POP's own rules allow", () => {
    const read = readPopOutput({
      e_procedimento: true,
      nome: "Réplica — passo a passo!",
      gatilho: "prazo",
      passos: [
        {
          titulo: "  Ler a contestação ",
          dias: 2,
          antes: false,
          uteis: true,
          quem: "advogado_do_caso",
          funcao: "",
          checklist: ["Preliminares", "x"],
        },
        {
          titulo: "Revisar a réplica",
          dias: 3,
          antes: true,
          uteis: true,
          quem: "funcao",
          funcao: "socio",
          checklist: [],
        },
        {
          titulo: "Avisar o cliente",
          dias: 900,
          antes: false,
          uteis: false,
          quem: "funcao",
          funcao: "estagiario",
          checklist: [],
        },
        { titulo: "", dias: 1, antes: false, uteis: false, quem: "responsavel", funcao: "", checklist: [] },
      ],
      observacoes: "",
    });
    expect(read.name).toBe("Réplica, passo a passo.");
    expect(read.trigger).toBe("deadline");
    expect(read.steps).toEqual([
      {
        title: "Ler a contestação",
        offset: "D+2u",
        who: "case_lawyer",
        function: null,
        user: null,
        one_work: null,
        checklist: ["Preliminares"],
        after: null,
      },
      {
        title: "Revisar a réplica",
        offset: "D-3u",
        who: "function",
        function: "socio",
        user: null,
        one_work: null,
        checklist: [],
        after: null,
      },
      {
        title: "Avisar o cliente",
        offset: "D+365",
        who: "responsible",
        function: null,
        user: null,
        one_work: null,
        checklist: [],
        after: null,
      },
    ]);
  });

  it("gives a case's lawyer to the case's responsible outside a deadline, and reads nothing it does not know", () => {
    const read = readPopOutput({
      e_procedimento: true,
      gatilho: "caso_aberto",
      passos: [{ titulo: "Dar as boas vindas", dias: 0, quem: "advogado_do_caso" }],
    });
    expect(read.trigger).toBe("case_opened");
    expect(read.steps[0].who).toBe("responsible");
    expect(readPopOutput(null)).toEqual({ isProcedure: false, name: "", trigger: "manual", steps: [], note: "" });
  });
});
