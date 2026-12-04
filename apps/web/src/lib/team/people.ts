import { type FirmFunction, isFirmFunction, isOrgRole, type OrgRole } from "@/lib/firm/roles";
import { type Pop, type PopTrigger, readPop } from "@/lib/tasks/tasks";

/**
 * The firm's Time as `firm_team_people` (migration 0322) answers it: each person who works in the firm, with an
 * account in ONE or without one, the bond that says where the pay goes, the cost centre, the open invitation and how
 * far the POP of the admission or of the exit is. Nothing of a salary. Pure.
 */

/** The bonds, in the order the admission lists them, and where each one's pay goes. */
export const TEAM_BONDS = ["socio", "associado", "empregado", "estagiario", "prestador"] as const;
export type TeamBond = (typeof TEAM_BONDS)[number];
export const isTeamBond = (value: unknown): value is TeamBond =>
  typeof value === "string" && (TEAM_BONDS as readonly string[]).includes(value);

/** Where the pay of a bond goes: a share in the books, the payroll, or the bills to pay. */
export type PayWay = "share" | "payroll" | "bills";
export const PAY_WAY: Record<TeamBond, PayWay> = {
  socio: "share",
  associado: "share",
  empregado: "payroll",
  estagiario: "payroll",
  prestador: "bills",
};

export type TeamProgress = { run: string; pop: string | null; done: number; total: number };

export type TeamMember = {
  id: string;
  userId: string | null;
  name: string;
  email: string | null;
  jobTitle: string | null;
  bond: TeamBond | null;
  costCenter: { id: string; name: string } | null;
  admittedOn: string | null;
  leftOn: string | null;
  leftKind: "registered" | "account_removed" | "left_firm" | null;
  /** Read only by who manages the team. */
  leftReason: string | null;
  cpf: string | null;
  fileId: string | null;
  /** The account is in the firm now. */
  member: boolean;
  role: OrgRole | null;
  firmFunction: FirmFunction | null;
  accessEndedAt: string | null;
  invitation: { id: string; expiresAt: string; firmFunction: FirmFunction | null } | null;
  admission: TeamProgress | null;
  exit: TeamProgress | null;
};

export type TeamPeopleData = {
  manages: boolean;
  today: string;
  people: TeamMember[];
  /** The POPs of admission and exit in force, with their steps. */
  pops: Pop[];
  /** The firm's cost centres, for who manages the team; empty for everybody else. */
  costCenters: { id: string; name: string }[];
};

const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);
const count = (value: unknown): number => {
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
};
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

function progressOf(value: unknown): TeamProgress | null {
  const row = record(value);
  const run = text(row?.run);
  if (!row || !run) return null;
  return { run, pop: text(row.pop), done: count(row.done), total: count(row.total) };
}

const LEFT_KINDS = ["registered", "account_removed", "left_firm"] as const;

function memberOf(value: unknown): TeamMember | null {
  const row = record(value);
  const id = text(row?.id);
  const name = text(row?.name);
  if (!row || !id || !name) return null;
  const center = record(row.cost_center);
  const invitation = record(row.invitation);
  const leftKind = LEFT_KINDS.find((kind) => kind === row.left_kind) ?? null;
  return {
    id,
    userId: text(row.user_id),
    name,
    email: text(row.email),
    jobTitle: text(row.job_title),
    bond: isTeamBond(row.bond) ? row.bond : null,
    costCenter:
      center && text(center.id) && text(center.name) ? { id: String(center.id), name: String(center.name) } : null,
    admittedOn: text(row.admitted_on),
    leftOn: text(row.left_on),
    leftKind,
    leftReason: text(row.left_reason),
    cpf: text(row.cpf),
    fileId: text(row.file_id),
    member: row.member === true,
    role: isOrgRole(row.role) ? row.role : null,
    firmFunction: isFirmFunction(row.firm_function) ? row.firm_function : null,
    accessEndedAt: text(row.access_ended_at),
    invitation:
      invitation && text(invitation.id) && text(invitation.expires_at)
        ? {
            id: String(invitation.id),
            expiresAt: String(invitation.expires_at),
            firmFunction: isFirmFunction(invitation.firm_function) ? invitation.firm_function : null,
          }
        : null,
    admission: progressOf(row.admission),
    exit: progressOf(row.exit),
  };
}

/** The answer of `firm_team_people`, or null when it says nothing (not of the firm) or cannot be read. */
export function readTeamPeople(value: unknown): TeamPeopleData | null {
  const row = record(value);
  if (!row || !Array.isArray(row.people)) return null;
  const centers = Array.isArray(row.cost_centers) ? row.cost_centers : [];
  return {
    manages: row.manages === true,
    today: text(row.today) ?? "",
    people: row.people.map(memberOf).filter((member): member is TeamMember => member !== null),
    pops: (Array.isArray(row.pops) ? row.pops : [])
      .map((pop) => readPop(pop))
      .filter((pop): pop is Pop => pop !== null && (pop.trigger === "admission" || pop.trigger === "exit")),
    costCenters: centers.flatMap((center) => {
      const item = record(center);
      return item && text(item.id) && text(item.name) ? [{ id: String(item.id), name: String(item.name) }] : [];
    }),
  };
}

/** Whether a person has left the firm by a day: an exit on that day or before. */
export const hasLeft = (member: Pick<TeamMember, "leftOn">, today: string): boolean =>
  member.leftOn !== null && member.leftOn <= today;

/** An admission still going: its POP has tasks and not all are done. */
export const admissionGoing = (member: Pick<TeamMember, "admission" | "leftOn">): boolean =>
  member.leftOn === null && member.admission !== null && member.admission.total > member.admission.done;

/** The POP in force for an event of the team, when the firm wrote one. */
export const teamPopFor = (pops: readonly Pop[], trigger: Extract<PopTrigger, "admission" | "exit">): Pop | null =>
  pops.find((pop) => pop.trigger === trigger && !pop.archivedAt) ?? null;

/**
 * The rows the Time shows beside the accounts of the firm: who works without an account, and who was admitted and
 * has not joined yet (their invitation open, or not sent), each once; who left is listed apart.
 */
export function timeRows(
  people: readonly TeamMember[],
  today: string,
): { accounts: Map<string, TeamMember>; outside: TeamMember[]; left: TeamMember[] } {
  const accounts = new Map<string, TeamMember>();
  const outside: TeamMember[] = [];
  const left: TeamMember[] = [];
  for (const member of people) {
    if (hasLeft(member, today) || (member.leftKind !== null && !member.member && member.userId !== null)) {
      left.push(member);
      continue;
    }
    if (member.member && member.userId) accounts.set(member.userId, member);
    else outside.push(member);
  }
  return { accounts, outside, left };
}
