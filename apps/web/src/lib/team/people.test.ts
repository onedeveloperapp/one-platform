import { describe, expect, it } from "vitest";

import { readAdmissionOutput } from "@/lib/team/admission-reading";
import { admissionGoing, PAY_WAY, readTeamPeople, teamPopFor, timeRows } from "@/lib/team/people";

const answer = {
  manages: true,
  today: "2026-12-03",
  people: [
    {
      id: "p1",
      user_id: "u1",
      name: "Lia Souza",
      email: "lia@exemplo.invalid",
      bond: "socio",
      member: true,
      role: "owner",
      firm_function: "socio",
      cost_center: { id: "c1", name: "Administrativo" },
    },
    {
      id: "p2",
      user_id: null,
      name: "Joana Lima",
      email: null,
      bond: "empregado",
      member: false,
      job_title: "Recepção",
    },
    {
      id: "p3",
      user_id: null,
      name: "Ana Prado",
      email: "ana@exemplo.invalid",
      bond: "empregado",
      member: false,
      invitation: { id: "i1", expires_at: "2026-12-08T12:00:00Z", firm_function: "advogado" },
      admission: { run: "r1", pop: "Admissão", done: 2, total: 6 },
    },
    {
      id: "p4",
      user_id: "u4",
      name: "Rafa Costa",
      bond: "associado",
      member: false,
      left_on: "2026-12-01",
      left_kind: "registered",
      left_reason: "Fim da associação",
    },
    {
      id: "p5",
      user_id: "u5",
      name: "Duda Reis",
      bond: "bolsista",
      member: true,
      left_on: "2026-12-20",
      left_kind: "registered",
    },
    { id: "", name: "sem id" },
  ],
  pops: [
    {
      id: "pop1",
      name: "Admissão",
      trigger: "admission",
      steps: [{ title: "Assinar o contrato", offset: "D+0", who: "applier" }],
    },
    { id: "pop2", name: "Réplica", trigger: "deadline", steps: [{ title: "Ler", offset: "D+0", who: "applier" }] },
  ],
  cost_centers: [{ id: "c1", name: "Administrativo" }, { name: "sem id" }],
};

describe("the Time as the database answers it (0322)", () => {
  it("reads each person, a bond it does not know as none, and only the POPs of the team", () => {
    const data = readTeamPeople(answer);
    expect(data?.people.map((person) => person.id)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    expect(data?.people[0].costCenter).toEqual({ id: "c1", name: "Administrativo" });
    expect(data?.people[4].bond).toBeNull();
    expect(data?.people[2].invitation?.firmFunction).toBe("advogado");
    expect(data?.pops.map((pop) => pop.id)).toEqual(["pop1"]);
    expect(data?.costCenters).toEqual([{ id: "c1", name: "Administrativo" }]);
    expect(readTeamPeople(null)).toBeNull();
    expect(readTeamPeople({ people: "x" })).toBeNull();
  });

  it("lists the accounts by their account, who works without one apart, and who left by the day apart", () => {
    const data = readTeamPeople(answer)!;
    const rows = timeRows(data.people, data.today);
    expect([...rows.accounts.keys()]).toEqual(["u1", "u5"]);
    expect(rows.outside.map((person) => person.id)).toEqual(["p2", "p3"]);
    expect(rows.left.map((person) => person.id)).toEqual(["p4"]);
  });

  it("says an admission is going while its POP has tasks to do, and the pay of each bond", () => {
    const data = readTeamPeople(answer)!;
    expect(data.people.filter(admissionGoing).map((person) => person.id)).toEqual(["p3"]);
    expect(teamPopFor(data.pops, "admission")?.name).toBe("Admissão");
    expect(teamPopFor(data.pops, "exit")).toBeNull();
    expect(PAY_WAY).toEqual({
      socio: "share",
      associado: "share",
      empregado: "payroll",
      estagiario: "payroll",
      prestador: "bills",
    });
  });
});

describe("the document of an admission as ONE read it (0322)", () => {
  it("keeps what holds: a CPF that checks, a day within a year, a bond it knows", () => {
    const read = readAdmissionOutput(
      {
        e_documento_de_admissao: true,
        nome: "  Ana   Prado ",
        cpf: "529.982.247-25",
        data_admissao: "2026-12-08",
        cargo: "Advogada júnior",
        vinculo: "empregado",
        observacoes: "Confira a data — está apagada!",
      },
      { today: "2026-12-03" },
    );
    expect(read).toEqual({
      isAdmission: true,
      name: "Ana Prado",
      cpf: "52998224725",
      admittedOn: "2026-12-08",
      jobTitle: "Advogada júnior",
      bond: "empregado",
      note: "Confira a data, está apagada.",
    });
  });

  it("leaves out what does not hold, and invents nothing", () => {
    const read = readAdmissionOutput(
      {
        e_documento_de_admissao: false,
        nome: "A",
        cpf: "111.111.111-11",
        data_admissao: "2020-01-01",
        vinculo: "bolsista",
      },
      { today: "2026-12-03" },
    );
    expect(read).toEqual({ isAdmission: false, name: "", cpf: "", admittedOn: "", jobTitle: "", bond: null, note: "" });
  });
});
