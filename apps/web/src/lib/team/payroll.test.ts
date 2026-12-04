import { describe, expect, it } from "vitest";

import {
  fifthWorkingDay,
  monthOf,
  payrollStanding,
  payrollTotals,
  previousMonth,
  readPayroll,
  readPayrollOutput,
  recentMonths,
} from "@/lib/team/payroll";

const month = {
  month: "2026-11-01",
  writes: true,
  state: { id: "m1", status: "open", file_id: "f1", read_at: "2026-12-03T13:00:00Z", read_by: "Carla Freitas" },
  lines: [
    {
      id: "l1",
      report_name: "JOANA LIMA",
      person_id: "p1",
      person: "Joana Lima",
      bond: "empregado",
      cost_center: "Administrativo",
      gross_cents: 480000,
      charges_cents: 163200,
      benefits_cents: 65000,
      net_cents: 398240,
      read_fields: ["gross", "charges", "benefits", "net", "salario"],
    },
    {
      id: "l2",
      report_name: "Bia Sales",
      person_id: "p2",
      person: "Bia Sales",
      gross_cents: 180000,
      charges_cents: 0,
      benefits_cents: null,
      net_cents: 180000,
    },
    {
      id: "l3",
      report_name: "Pedro Alves",
      person_id: null,
      gross_cents: 250000,
      charges_cents: 85000,
      benefits_cents: 30000,
      net_cents: 220000,
    },
    {
      id: "l4",
      report_name: "Fora",
      person_id: null,
      set_aside: true,
      gross_cents: 1,
      charges_cents: 1,
      benefits_cents: 1,
      net_cents: 1,
    },
    { id: "", report_name: "sem id" },
  ],
  missing: [{ id: "p9", name: "Ana Prado", bond: "empregado", admitted_on: "2026-12-08" }],
  people: [{ id: "p1", name: "Joana Lima" }],
  closed: [{ month: "2026-10-01", total_cents: 1218800, closed_at: "2026-11-05T12:00:00Z", closed_by: "Lia Martins" }],
  centers: [
    { center: "Administrativo", cents: 708200 },
    { center: null, cents: 180000 },
  ],
};

describe("a month's payroll as the database answers it (0323)", () => {
  it("reads the month, its lines with the values read, and the months closed before", () => {
    const read = readPayroll(month)!;
    expect(read.lines.map((line) => line.id)).toEqual(["l1", "l2", "l3", "l4"]);
    expect(read.lines[0].read).toEqual(["gross", "charges", "benefits", "net"]);
    expect(read.lines[1].cents.benefits).toBeNull();
    expect(read.state?.status).toBe("open");
    expect(read.closed[0]).toEqual({
      month: "2026-10-01",
      totalCents: 1218800,
      closedAt: "2026-11-05T12:00:00Z",
      closedBy: "Lia Martins",
    });
    expect(readPayroll(null)).toBeNull();
  });

  it("says what is owed: a name the Time lacks and a value missing, never of a line set aside", () => {
    const standing = payrollStanding(readPayroll(month)!);
    expect(standing.kind).toBe("check");
    if (standing.kind !== "check") return;
    expect(standing.unmatched.map((line) => line.id)).toEqual(["l3"]);
    expect(standing.missingValues.map((line) => line.id)).toEqual(["l2"]);
    expect(standing.read).toBe(4);
    expect(payrollStanding({ state: null, lines: [] })).toEqual({ kind: "empty" });
  });

  it("adds the lines kept in the payroll, value by value", () => {
    expect(payrollTotals(readPayroll(month)!.lines)).toEqual({
      gross: 910000,
      charges: 248200,
      benefits: 95000,
      net: 798240,
    });
  });
});

describe("the months of the payroll", () => {
  it("names a month by its first day, and the one before", () => {
    expect(monthOf("2026-11")).toBe("2026-11-01");
    expect(monthOf("2026-11-14")).toBe("2026-11-01");
    expect(monthOf("2026-13")).toBeNull();
    expect(previousMonth("2026-01-10")).toBe("2025-12-01");
    expect(recentMonths("2026-02-03", 3)).toEqual(["2026-02-01", "2026-01-01", "2025-12-01"]);
  });

  it("proposes the fifth working day of the next month, Saturdays counted and Sundays and national holidays not", () => {
    // December 2026 starts on a Tuesday: 1, 2, 3, 4 and 5 (a Saturday).
    expect(fifthWorkingDay("2026-11-01")).toBe("2026-12-05");
    // January 2027 starts on a Friday, a national holiday: 2 (Saturday), 4, 5, 6, 7.
    expect(fifthWorkingDay("2026-12-01")).toBe("2027-01-07");
    // May 2027: the 1st (Saturday) is Labour Day, the 2nd a Sunday: 3, 4, 5, 6, 7.
    expect(fifthWorkingDay("2027-04-01")).toBe("2027-05-07");
  });
});

describe("the accountant's report as ONE read it (0323)", () => {
  it("keeps each person with what was read, a value it could not read as none, never zero", () => {
    const read = readPayrollOutput({
      e_relatorio_de_folha: true,
      competencia: "2026-11",
      pessoas: [
        {
          nome: " Joana  Lima ",
          cpf: "529.982.247-25",
          bruto_centavos: 480000,
          encargos_centavos: 163200,
          beneficios_centavos: -1,
          liquido_centavos: 398240,
        },
        { nome: "X", cpf: "", bruto_centavos: 1, encargos_centavos: 1, beneficios_centavos: 1, liquido_centavos: 1 },
        {
          nome: "Pedro Alves",
          cpf: "111.111.111-11",
          bruto_centavos: 999999999999,
          encargos_centavos: 0,
          beneficios_centavos: 0,
          liquido_centavos: 0,
        },
      ],
      observacoes: "Confira o total — não fecha!",
    });
    expect(read.isPayroll).toBe(true);
    expect(read.month).toBe("2026-11-01");
    expect(read.lines).toEqual([
      {
        name: "Joana Lima",
        cpf: "52998224725",
        cents: { gross: 480000, charges: 163200, benefits: null, net: 398240 },
      },
      { name: "Pedro Alves", cpf: null, cents: { gross: null, charges: 0, benefits: 0, net: 0 } },
    ]);
    expect(read.note).toBe("Confira o total, não fecha.");
  });
});
