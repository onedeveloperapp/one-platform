import { isTeamBond, type TeamBond } from "@/lib/team/people";
import { isValidCpf, onlyDigits } from "@flyee/fields";
import { nationalHoliday } from "@flyee/rules/deadlines";

/**
 * The month's payroll (migration 0323): what `firm_payroll` answers, what ONE read of the accountant's report
 * (`equipe.folha.leitura`), the month a page shows and the day of pay a closing proposes. Pure.
 */

export const PAYROLL_TASK = "equipe.folha.leitura";
export const PAYROLL_VALUES = ["gross", "charges", "benefits", "net"] as const;
export type PayrollValue = (typeof PAYROLL_VALUES)[number];

export type PayrollLine = {
  id: string;
  reportName: string;
  personId: string | null;
  person: string | null;
  bond: TeamBond | null;
  costCenter: string | null;
  cents: Record<PayrollValue, number | null>;
  /** The values ONE read and nobody wrote over yet. */
  read: PayrollValue[];
  setAside: boolean;
};

export type PayrollMonth = {
  month: string;
  writes: boolean;
  state: {
    id: string;
    status: "open" | "closed";
    fileId: string | null;
    readAt: string | null;
    readBy: string | null;
    payOn: string | null;
    closedAt: string | null;
    closedBy: string | null;
    totalCents: number | null;
  } | null;
  lines: PayrollLine[];
  /** People of the Time the payroll pays who are not in this month's report. */
  missing: { id: string; name: string; bond: TeamBond | null; admittedOn: string | null }[];
  /** The people of the Time a name of the report may be given to. */
  people: { id: string; name: string }[];
  closed: { month: string; totalCents: number; closedAt: string | null; closedBy: string | null }[];
  /** What the closing writes to the books, by cost centre: the gross, the charges and the benefits. */
  centers: { center: string | null; cents: number }[];
};

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const cents = (value: unknown): number | null => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed) : null;
};
const isValue = (value: unknown): value is PayrollValue =>
  typeof value === "string" && (PAYROLL_VALUES as readonly string[]).includes(value);

/** The answer of `firm_payroll`, or null when it says nothing (who does not read the books) or cannot be read. */
export function readPayroll(value: unknown): PayrollMonth | null {
  const row = record(value);
  const month = text(row?.month);
  if (!row || !month) return null;
  const state = record(row.state);
  return {
    month: month.slice(0, 10),
    writes: row.writes === true,
    state:
      state && text(state.id)
        ? {
            id: String(state.id),
            status: state.status === "closed" ? "closed" : "open",
            fileId: text(state.file_id),
            readAt: text(state.read_at),
            readBy: text(state.read_by),
            payOn: text(state.pay_on),
            closedAt: text(state.closed_at),
            closedBy: text(state.closed_by),
            totalCents: cents(state.total_cents),
          }
        : null,
    lines: (Array.isArray(row.lines) ? row.lines : []).flatMap((item) => {
      const line = record(item);
      const id = text(line?.id);
      const reportName = text(line?.report_name);
      if (!line || !id || !reportName) return [];
      return [
        {
          id,
          reportName,
          personId: text(line.person_id),
          person: text(line.person),
          bond: isTeamBond(line.bond) ? line.bond : null,
          costCenter: text(line.cost_center),
          cents: {
            gross: cents(line.gross_cents),
            charges: cents(line.charges_cents),
            benefits: cents(line.benefits_cents),
            net: cents(line.net_cents),
          },
          read: Array.isArray(line.read_fields) ? line.read_fields.filter(isValue) : [],
          setAside: line.set_aside === true,
        },
      ];
    }),
    missing: (Array.isArray(row.missing) ? row.missing : []).flatMap((item) => {
      const person = record(item);
      const id = text(person?.id);
      const name = text(person?.name);
      return person && id && name
        ? [{ id, name, bond: isTeamBond(person.bond) ? person.bond : null, admittedOn: text(person.admitted_on) }]
        : [];
    }),
    people: (Array.isArray(row.people) ? row.people : []).flatMap((item) => {
      const person = record(item);
      const id = text(person?.id);
      const name = text(person?.name);
      return id && name ? [{ id, name }] : [];
    }),
    closed: (Array.isArray(row.closed) ? row.closed : []).flatMap((item) => {
      const past = record(item);
      const at = text(past?.month);
      return past && at
        ? [
            {
              month: at.slice(0, 10),
              totalCents: cents(past.total_cents) ?? 0,
              closedAt: text(past.closed_at),
              closedBy: text(past.closed_by),
            },
          ]
        : [];
    }),
    centers: (Array.isArray(row.centers) ? row.centers : []).flatMap((item) => {
      const center = record(item);
      return center ? [{ center: text(center.center), cents: cents(center.cents) ?? 0 }] : [];
    }),
  };
}

/** Where a month stands for the person who reads it: nothing sent, to check (with what is owed), or closed. */
export type PayrollStanding =
  | { kind: "empty" }
  | { kind: "check"; unmatched: PayrollLine[]; missingValues: PayrollLine[]; read: number }
  | { kind: "closed" };

export function payrollStanding(month: Pick<PayrollMonth, "state" | "lines">): PayrollStanding {
  if (!month.state) return { kind: "empty" };
  if (month.state.status === "closed") return { kind: "closed" };
  const live = month.lines.filter((line) => !line.setAside);
  return {
    kind: "check",
    unmatched: live.filter((line) => line.personId === null),
    missingValues: live.filter((line) => PAYROLL_VALUES.some((value) => line.cents[value] === null)),
    read: live.reduce((sum, line) => sum + line.read.length, 0),
  };
}

/** The sums of a month's lines kept in the payroll, value by value. */
export function payrollTotals(lines: readonly PayrollLine[]): Record<PayrollValue, number> {
  const totals: Record<PayrollValue, number> = { gross: 0, charges: 0, benefits: 0, net: 0 };
  for (const line of lines) {
    if (line.setAside) continue;
    for (const value of PAYROLL_VALUES) totals[value] += line.cents[value] ?? 0;
  }
  return totals;
}

/** "2026-11-01" for a month given as "2026-11" or any day of it; null when it is no month. */
export function monthOf(value: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})/.exec(value ?? "");
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? `${match[1]}-${match[2]}-01` : null;
}

/** The month before a day's month. */
export function previousMonth(today: string): string {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  return month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, "0")}-01`;
}

/** The last months up to a day's month, newest first, for the month's selector. */
export function recentMonths(today: string, count = 12): string[] {
  const months: string[] = [];
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  for (let index = 0; index < count; index += 1) {
    months.push(`${year}-${String(month).padStart(2, "0")}-01`);
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return months;
}

/**
 * The day of pay a closing proposes: the fifth working day of the month after the payroll's (CLT, art. 459, § 1º),
 * counting Monday to Saturday as the law does and skipping Sundays and the national holidays of federal law (the
 * rule of the deadlines, `nationalHoliday`); the person changes it where the firm pays on another day or a holiday
 * of its city falls in between. December's payroll had been proposed for 6 January, counting the 1st.
 */
export function fifthWorkingDay(month: string): string {
  const [year, number] = [Number(month.slice(0, 4)), Number(month.slice(5, 7))];
  const day = new Date(Date.UTC(number === 12 ? year + 1 : year, number === 12 ? 0 : number, 1, 12));
  let counted = 0;
  for (;;) {
    if (day.getUTCDay() !== 0 && nationalHoliday(day.toISOString().slice(0, 10)) === null) counted += 1;
    if (counted === 5) return day.toISOString().slice(0, 10);
    day.setUTCDate(day.getUTCDate() + 1);
  }
}

export type PayrollRead = {
  isPayroll: boolean;
  /** The month the report says, "2026-11-01", or null. */
  month: string | null;
  lines: { name: string; cpf: string | null; cents: Record<PayrollValue, number | null> }[];
  note: string;
};

const plain = (value: string) => value.replace(/\s*[–—]\s*/g, ", ").replace(/!/g, ".");
const ceiling = 100_000_000;

/** What ONE read of the accountant's report, as the month takes it: a value it could not read is none, never zero. */
export function readPayrollOutput(raw: unknown): PayrollRead {
  const answer = record(raw) ?? {};
  const value = (item: Record<string, unknown>, key: string) => {
    const parsed = typeof item[key] === "number" ? Math.round(item[key] as number) : -1;
    return parsed >= 0 && parsed <= ceiling ? parsed : null;
  };
  const people = Array.isArray(answer.pessoas) ? answer.pessoas : [];
  return {
    isPayroll: answer.e_relatorio_de_folha === true,
    month: monthOf(typeof answer.competencia === "string" ? answer.competencia : null),
    lines: people.slice(0, 300).flatMap((item) => {
      const person = record(item);
      const name = typeof person?.nome === "string" ? plain(person.nome.replace(/\s+/g, " ").trim()).slice(0, 120) : "";
      if (!person || name.length < 2) return [];
      const cpf = onlyDigits(typeof person.cpf === "string" ? person.cpf : "");
      return [
        {
          name,
          cpf: cpf.length === 11 && isValidCpf(cpf) ? cpf : null,
          cents: {
            gross: value(person, "bruto_centavos"),
            charges: value(person, "encargos_centavos"),
            benefits: value(person, "beneficios_centavos"),
            net: value(person, "liquido_centavos"),
          },
        },
      ];
    }),
    note: plain(typeof answer.observacoes === "string" ? answer.observacoes.replace(/\s+/g, " ").trim() : "").slice(
      0,
      300,
    ),
  };
}
