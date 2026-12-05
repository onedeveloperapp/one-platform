import "server-only";

import { momentLabel } from "@/lib/ai/approvals";
import {
  isPackageStatus,
  mayBeAtCourt,
  type OneFiling,
  oneFilingOf,
  type PackageStatus,
  QUEUE_SHOWN,
} from "@/lib/cases/filing";
import { type FilingSheetData, filingSheetOf } from "@/lib/cases/filing-sheet";
import { versionBelow } from "@/lib/filing-ways/versions";
import { isWay, type ScreenFilingFacts, type Way } from "@/lib/filing-ways/ways";
import { pscAvailable } from "@/lib/psc/provider";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * What a screen reads of the filing packages (migration 0027), under the
 * person's own session: the packages of one case with their files and
 * receipt, and the firm's filing queue. A read that fails throws: a screen
 * shows an error, never a case or a queue with no package.
 */

export type FilingItem = {
  id: string;
  position: number;
  name: string;
  bytes: number;
  pages: number | null;
  documentId: string | null;
  /** Which part of its document the file is, and of how many: 1 of 1 for a file that was not cut. */
  part: number;
  parts: number;
  /** The `.p7s` ONE signed of this file (0042), when the package is signed. */
  signed: boolean;
};

/**
 * What the package owes of its signature (migration 0042), where the court's
 * system takes its files already signed (a `.p7s` each).
 */
export type FilingSignature = {
  /** The court's system takes the files already signed. */
  takesSigned: boolean;
  /** A lawyer can authorize ONE at some PSC here: the platform's client is registered at one the list offers. */
  cloudSigning: boolean;
  /** A person confirmed the court system's row, the form of its signed files included. */
  formatConfirmed: boolean;
  status: "due" | "waiting" | "signed" | "failed" | null;
  /** Why it waits or failed: a short code (the lawyer's to put right, or a failure). */
  error: string | null;
  signedBy: string | null;
  signedLabel: string | null;
  /** A lawyer of the lawsuit asked for it with their own authorization. */
  requestedBy: string | null;
  /** The person reading signs the lawsuit: they may ask ONE to sign with their own authorization. */
  viewerSigns: boolean;
  /** The person reading has an authorization of their own in force: what they ask is signed with it, and nobody else's. */
  viewerAuthorized: boolean;
  /** The files were signed with the certificate of the person reading: the `.p7s` are theirs alone to take. */
  viewerSigned: boolean;
  /** The person reading asked for the signature in course. */
  viewerRequested: boolean;
};

export type FilingReceipt = { id: string; cnj: string; filedOn: string };

/**
 * What holds a package itself (0288, `filing_package_hold`), apart from what holds its lawsuit: built for the lawsuit
 * as it was, a contact the court's screen asks that the case lacks, or its case paused until a meeting with the
 * client (0351).
 */
const PACKAGE_HELD = ["package_outdated", "contact_missing", "case_paused"] as const;
export type PackageHeld = (typeof PACKAGE_HELD)[number];
const packageHeld = (code: string | undefined): PackageHeld | null =>
  (PACKAGE_HELD as readonly string[]).includes(code ?? "") ? (code as PackageHeld) : null;

/** The package of a lawsuit, as the case shows it. */
/**
 * ONE filing a package itself (0101): through which channel (the court's MNI, or the test court of a test case), what
 * keeps it from doing so now, how the firm has the decision, and what came of the submission. Null when it could
 * not be read: the card then shows the lawyer's own way, as before.
 */
export type FilingByOne = {
  channel: "mni" | "test_court" | null;
  /**
   * The court's screen where ONE may file it instead (0263), with the ways the platform turned on there, the firm's
   * way and how each lawyer of the lawsuit files there (`screenStanding` says whose turn it is): a lawyer hands it to
   * ONE in a batch on /protocolo. Null where the court has no such system, or what it needs could not be read.
   */
  screen: ScreenFilingFacts | null;
  blocker: string | null;
  mode: "auto" | "sampled" | "approval";
  submission: {
    id: string;
    /** `confirming`: filed by a lawyer's batch up to the court's summary, waiting for the lawyer's word (0264). */
    status: "owed" | "claimed" | "confirming" | "sending" | "filed" | "refused" | "unknown" | "failed";
    /** Through the court's channel or the test court, or on the court's screen by a lawyer's batch (0264). */
    channel: "mni" | "test_court" | "browser" | "extension";
    protocol: string | null;
    caseNumber: string | null;
    message: string | null;
    error: string | null;
    attempts: number;
    retryAfter: string | null;
    filedAt: string | null;
    requested: boolean;
  } | null;
  /**
   * The latest lookup of a filing that may be at the court, in the court's system by a lawyer's extension (0314): at
   * work, not found, unclear or stopped, and when. Absent where none was made, or it could not be read.
   */
  lookup?: FilingLookupState | null;
  /**
   * The batch a filing on the court's screen is in while it goes (0264), so the case says whose turn it is there and
   * the lawyer answers in place: the court's code, their extension, the confirmation of ONE's first filing (0316).
   * Absent where the filing is in no batch in course, or it could not be read.
   */
  batch?: FilingBatchState | null;
  /**
   * The viewer's own extension, where they are a lawyer of a lawsuit that may be at the court (0317): none linked, below
   * the least version ONE gives work to, or ready to look the filing up. Absent for anyone else, or when unread.
   */
  extension?: ViewerExtension | null;
};

/** The viewer's own extension, as ONE gives it work (0317). */
export type ViewerExtension = "none" | "outdated" | "ready";

/** The batch of a filing on a court's screen, as the case reads it (0264, 0316). */
export type FilingBatchState = {
  id: string;
  status: "approved" | "running" | "awaiting_code" | "awaiting_confirmation";
  way: "browser" | "extension";
  /** The lawyer whose access files it, who approved it: the one who answers the court's code and confirms. */
  personId: string | null;
  codeKind: "app" | "email" | null;
  /** The court's screen ONE kept where it stopped before the first filing in a system, for the lawyer to look at. */
  summaryFileId: string | null;
};

const OPEN_BATCH = ["approved", "running", "awaiting_code", "awaiting_confirmation"] as const;

/** The batch in course of each filing named, by filing (0316); a read that fails says nothing of any. */
async function batchesOf(supabase: SupabaseClient, submissionIds: string[]): Promise<Map<string, FilingBatchState>> {
  if (submissionIds.length === 0) return new Map();
  const submissions = await supabase
    .from("filing_submissions")
    .select("id, batch_id, summary_file_id")
    .in("id", submissionIds);
  if (submissions.error || !Array.isArray(submissions.data)) return new Map();
  const rows = (submissions.data as { id: string; batch_id: string | null; summary_file_id: string | null }[]).filter(
    (row) => row.batch_id !== null,
  );
  if (rows.length === 0) return new Map();
  const batches = await supabase
    .from("filing_batches")
    .select("id, status, way, person_id, code_kind")
    .in("id", [...new Set(rows.map((row) => row.batch_id as string))]);
  if (batches.error || !Array.isArray(batches.data)) return new Map();
  const byId = new Map(
    (
      batches.data as { id: string; status: string; way: string; person_id: string | null; code_kind: string | null }[]
    ).map((row) => [row.id, row]),
  );
  const found = new Map<string, FilingBatchState>();
  for (const row of rows) {
    const batch = byId.get(row.batch_id as string);
    if (!batch || !(OPEN_BATCH as readonly string[]).includes(batch.status)) continue;
    if (batch.way !== "browser" && batch.way !== "extension") continue;
    found.set(row.id, {
      id: batch.id,
      status: batch.status as FilingBatchState["status"],
      way: batch.way,
      personId: batch.person_id,
      codeKind: batch.code_kind === "app" || batch.code_kind === "email" ? batch.code_kind : null,
      summaryFileId: row.summary_file_id,
    });
  }
  return found;
}

/** Where the lookup of a filing in the court's system stands (0314), and since when. */
export type FilingLookupState = {
  status: "working" | "found" | "not_found" | "unclear" | "stopped";
  at: string;
};

const LOOKUP_STATUSES = ["working", "found", "not_found", "unclear", "stopped"] as const;

/** The latest lookup of each filing named (0314), by filing; a read that fails says nothing of any. */
/** The viewer's own extension (0317): none linked, below the least version, or ready; null when unread or nobody. */
async function viewerExtension(
  supabase: SupabaseClient,
  firmId: string,
  viewerId: string | null,
): Promise<ViewerExtension | null> {
  if (!viewerId) return null;
  const [links, settings] = await Promise.all([
    supabase
      .from("extension_links")
      .select("version")
      .eq("org_id", firmId)
      .eq("user_id", viewerId)
      .is("ended_at", null)
      .not("linked_at", "is", null)
      .limit(1),
    supabase.from("platform_settings").select("value").eq("key", "extension").maybeSingle(),
  ]);
  if (links.error || !Array.isArray(links.data)) return null;
  const row = (links.data as { version: string | null }[])[0];
  if (!row) return "none";
  const minimum = (settings.data as { value?: { minimum_version?: unknown } } | null)?.value?.minimum_version;
  return versionBelow(row.version ?? null, typeof minimum === "string" ? minimum : null) ? "outdated" : "ready";
}

async function lookupsOf(supabase: SupabaseClient, submissionIds: string[]): Promise<Map<string, FilingLookupState>> {
  if (submissionIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from("filing_lookups")
    .select("submission_id, status, created_at, finished_at")
    .in("submission_id", submissionIds)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !Array.isArray(data)) return new Map();
  const latest = new Map<string, FilingLookupState>();
  for (const row of data as {
    submission_id: string;
    status: string;
    created_at: string;
    finished_at: string | null;
  }[]) {
    if (latest.has(row.submission_id) || !(LOOKUP_STATUSES as readonly string[]).includes(row.status)) continue;
    latest.set(row.submission_id, {
      status: row.status as FilingLookupState["status"],
      at: row.finished_at ?? row.created_at,
    });
  }
  return latest;
}

const SUBMISSION_STATUSES = [
  "owed",
  "claimed",
  "confirming",
  "sending",
  "filed",
  "refused",
  "unknown",
  "failed",
] as const;
const SUBMISSION_CHANNELS = ["mni", "test_court", "browser", "extension"] as const;

/** One package's row of `case_filing_by_one`, read. */
function filingByOneOf(row: Record<string, unknown>): FilingByOne {
  const sub = row.submission && typeof row.submission === "object" ? (row.submission as Record<string, unknown>) : null;
  const status = (SUBMISSION_STATUSES as readonly unknown[]).includes(sub?.status)
    ? (sub?.status as FilingByOne["submission"] extends infer S ? (S extends { status: infer T } ? T : never) : never)
    : null;
  const text = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
  return {
    channel: row.channel === "mni" || row.channel === "test_court" ? row.channel : null,
    screen: null,
    blocker: text(row.blocker),
    mode: row.mode === "approval" || row.mode === "sampled" ? row.mode : "auto",
    submission:
      sub && status
        ? {
            id: String(sub.id),
            status,
            channel: (SUBMISSION_CHANNELS as readonly unknown[]).includes(sub.channel)
              ? (sub.channel as (typeof SUBMISSION_CHANNELS)[number])
              : "test_court",
            protocol: text(sub.protocol),
            caseNumber: text(sub.case_number),
            message: text(sub.message),
            error: text(sub.error),
            attempts: typeof sub.attempts === "number" ? sub.attempts : 0,
            retryAfter: text(sub.retry_after),
            filedAt: text(sub.filed_at),
            requested: sub.requested === true,
          }
        : null,
  };
}

export type CaseFiling = {
  id: string;
  proceedingId: string;
  court: string;
  system: string;
  /** The kind of lawsuit it was built for: one whose kind changed since is built again. */
  kind: "juizado" | "comum";
  status: PackageStatus;
  petitionDocumentId: string;
  documentIds: string[];
  /** The limit of the court's system the package was built under, and whether a person had confirmed it. */
  limitBytes: number | null;
  limitConfirmed: boolean;
  /** The petition's own limit in the system, when it gives one (0036). */
  petitionLimitBytes: number | null;
  /** What cannot go as it is, by document. */
  problems: { documentId: string; code: string }[];
  error: string | null;
  requestedLabel: string;
  /** When it was asked for: since when the case waits at its filing. */
  requestedAt: string;
  /** Asked long enough ago that a job should have built it by now. */
  slow: boolean;
  items: FilingItem[];
  receipt: FilingReceipt | null;
  /**
   * What keeps its lawsuit from being filed now (0025, `filing_blockers`): a family split nobody chose, or a claimant
   * whose word on the civil court is not a yes. A package built before that changed is not to be filed.
   */
  blocker: string | null;
  /**
   * What holds the package itself, apart from its lawsuit (0288, `filing_package_holds`): built for the lawsuit as it
   * was, or a contact the court's screen asks and the case lacks. The top of the case says it; the card reads the
   * same from the package and its sheet. Absent when it could not be read.
   */
  held?: PackageHeld | null;
  signature: FilingSignature;
  /** ONE filing it itself (0101); null when it could not be read. */
  byOne: FilingByOne | null;
  /**
   * What the court's screen asks of a package ready to file, for the guide of who files it by hand (0269,
   * `filing_package_sheet`); null for a package not ready, or when it could not be read (the card then says the steps
   * as before).
   */
  sheet: FilingSheetData | null;
};

type Embedded<T> = T | T[] | null;
const many = <T>(value: Embedded<T>): T[] => (Array.isArray(value) ? value : value ? [value] : []);
const one = <T>(value: Embedded<T>): T | null => (Array.isArray(value) ? (value[0] ?? null) : value);

type PackageRow = {
  id: string;
  case_id: string;
  proceeding_id: string;
  court: string;
  system: string;
  kind: string;
  status: string;
  petition_document_id: string;
  document_ids: string[] | null;
  limit_bytes: number | null;
  limit_confirmed: boolean;
  petition_limit_bytes: number | null;
  problems: unknown;
  error: string | null;
  requested_at: string;
  signature_status: string | null;
  signature_error: string | null;
  signed_by: string | null;
  signed_at: string | null;
  signer_requested: string | null;
  filing_package_items: Embedded<{
    id: string;
    position: number;
    name: string;
    bytes: number;
    pages: number | null;
    document_id: string | null;
    part: number;
    parts: number;
    signed_file_id: string | null;
  }>;
  filing_receipts: Embedded<{ id: string; cnj: string; filed_on: string }>;
};

const PACKAGE_COLUMNS =
  "id, case_id, proceeding_id, court, system, kind, status, petition_document_id, document_ids, limit_bytes, limit_confirmed, petition_limit_bytes, problems, error, requested_at, signature_status, signature_error, signed_by, signed_at, signer_requested, filing_package_items(id, position, name, bytes, pages, document_id, part, parts, signed_file_id), filing_receipts(id, cnj, filed_on)";

const SIGNATURE_STATUSES = ["due", "waiting", "signed", "failed"] as const;

/** How long a package may wait to be built before the screen says a job is late. */
const SLOW_MINUTES = 3;

/** What the person reading is to a package's signature, and what the court's system takes. */
type SignatureContext = {
  takesSigned: boolean;
  cloudSigning: boolean;
  formatConfirmed: boolean;
  viewerId: string | null;
  viewerSigns: boolean;
  viewerAuthorized: boolean;
};

function toFiling(row: PackageRow, timeZone: string | null | undefined, context: SignatureContext): CaseFiling | null {
  if (!isPackageStatus(row.status)) return null;
  const receipt = one(row.filing_receipts);
  const problems = Array.isArray(row.problems) ? (row.problems as Record<string, unknown>[]) : [];
  return {
    id: row.id,
    proceedingId: row.proceeding_id,
    court: row.court,
    system: row.system,
    kind: row.kind === "comum" ? "comum" : "juizado",
    status: row.status,
    petitionDocumentId: row.petition_document_id,
    documentIds: row.document_ids ?? [],
    limitBytes: row.limit_bytes === null ? null : Number(row.limit_bytes),
    limitConfirmed: Boolean(row.limit_confirmed),
    petitionLimitBytes: row.petition_limit_bytes === null ? null : Number(row.petition_limit_bytes),
    problems: problems.flatMap((problem) =>
      typeof problem.document_id === "string" && typeof problem.code === "string"
        ? [{ documentId: problem.document_id, code: problem.code }]
        : [],
    ),
    error: row.error,
    requestedLabel: momentLabel(row.requested_at, timeZone),
    requestedAt: row.requested_at,
    slow: row.status === "requested" && Date.now() - new Date(row.requested_at).getTime() > SLOW_MINUTES * 60_000,
    blocker: null,
    byOne: null,
    sheet: null,
    signature: {
      takesSigned: context.takesSigned,
      cloudSigning: context.cloudSigning,
      formatConfirmed: context.formatConfirmed,
      status: (SIGNATURE_STATUSES as readonly string[]).includes(row.signature_status ?? "")
        ? (row.signature_status as FilingSignature["status"])
        : null,
      error: row.signature_error,
      signedBy: row.signed_by,
      signedLabel: row.signed_at ? momentLabel(row.signed_at, timeZone) : null,
      requestedBy: row.signer_requested,
      viewerSigns: context.viewerSigns,
      viewerAuthorized: context.viewerAuthorized,
      viewerSigned: context.viewerId !== null && row.signed_by === context.viewerId,
      viewerRequested: context.viewerId !== null && row.signer_requested === context.viewerId,
    },
    items: many(row.filing_package_items)
      .map((item) => ({
        id: item.id,
        position: item.position,
        name: item.name,
        bytes: Number(item.bytes),
        pages: item.pages,
        documentId: item.document_id,
        part: Number(item.part ?? 1),
        parts: Number(item.parts ?? 1),
        signed: item.signed_file_id !== null,
      }))
      .sort((a, b) => a.position - b.position),
    receipt: receipt ? { id: receipt.id, cnj: receipt.cnj, filedOn: receipt.filed_on } : null,
  };
}

/**
 * Whether a lawyer can authorize ONE at any PSC now: the platform's own client
 * is registered at one the list offers (as the team's card offers them).
 * Throws when the list could not be read.
 */
export async function cloudSigningOffered(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.from("psc_providers").select("slug").eq("active", true);
  if (error) throw new Error("the cloud signature providers could not be read");
  return ((data ?? []) as { slug: string }[]).some((row) => pscAvailable(row.slug));
}

/**
 * The packages of a case that still mean something: the one in course of each lawsuit, and the ones filed; with
 * what each owes of its signature, whether the person reading signs its lawsuit, and whether they have an
 * authorization of their own in force (read under their own session: a lawyer reads their own).
 */
export async function loadCaseFilings(
  supabase: SupabaseClient,
  firmId: string,
  caseId: string,
  timeZone: string | null | undefined,
  viewerId: string | null = null,
): Promise<CaseFiling[]> {
  const [packages, systems, lawyers, authorizations, cloudSigning, screens] = await Promise.all([
    supabase
      .from("filing_packages")
      .select(PACKAGE_COLUMNS)
      .eq("case_id", caseId)
      .eq("org_id", firmId)
      .neq("status", "cancelled")
      .order("requested_at", { ascending: false }),
    supabase.from("court_systems").select("court, proceeding_kind, system, confirmed").eq("signed_files", "p7s"),
    viewerId
      ? supabase.from("proceeding_lawyers").select("proceeding_id").eq("org_id", firmId).eq("user_id", viewerId)
      : Promise.resolve({ data: [] as { proceeding_id: string }[], error: null }),
    // A connection of a person is always their authorization at a PSC (0041).
    viewerId
      ? supabase
          .from("connections")
          .select("id")
          .eq("org_id", firmId)
          .eq("person_id", viewerId)
          .in("status", ["connected", "error"])
          .gt("expires_at", new Date(Date.now() + 60_000).toISOString())
          .limit(1)
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
    cloudSigningOffered(supabase),
    // Where ONE may file on the court's screen (0263), the firm's way and how each lawyer of the case's lawsuits
    // files there. A read that fails leaves the card as it was.
    screenFilingOf(supabase, firmId, caseId, viewerId),
  ]);
  if (packages.error || systems.error || lawyers.error || authorizations.error) {
    throw new Error("filing packages could not be read");
  }
  const signedSystems = new Map(
    ((systems.data ?? []) as { court: string; proceeding_kind: string; system: string; confirmed: boolean }[]).map(
      (row) => [`${row.court}/${row.proceeding_kind}/${row.system}`, Boolean(row.confirmed)],
    ),
  );
  const signs = new Set(((lawyers.data ?? []) as { proceeding_id: string }[]).map((row) => row.proceeding_id));
  const viewerAuthorized = (authorizations.data ?? []).length > 0;
  const filings = ((packages.data ?? []) as PackageRow[]).flatMap((row) => {
    const system = `${row.court}/${row.kind}/${row.system}`;
    return (
      toFiling(row, timeZone, {
        takesSigned: signedSystems.has(system),
        cloudSigning,
        formatConfirmed: signedSystems.get(system) === true,
        viewerId,
        viewerSigns: signs.has(row.proceeding_id),
        viewerAuthorized,
      }) ?? []
    );
  });
  const [blockers, holds, byOne, sheets] = await Promise.all([
    blockersOf(
      supabase,
      firmId,
      filings.filter((filing) => filing.status !== "filed").map((filing) => filing.proceedingId),
    ),
    // What holds each package itself (0288). A read that fails leaves it unsaid: the card reads it from the package.
    holdsOf(
      supabase,
      firmId,
      filings.filter((filing) => filing.status !== "filed").map((filing) => filing.id),
    ).catch(() => new Map<string, string>()),
    // What ONE does with each package (0101). A read that fails says nothing of it: the lawyer's own way shows.
    supabase.rpc("case_filing_by_one", { target_case: caseId }).then(
      ({ data, error }) =>
        new Map(
          error || !Array.isArray(data)
            ? []
            : (data as Record<string, unknown>[]).map((row) => [String(row.package_id), filingByOneOf(row)] as const),
        ),
      () => new Map<string, FilingByOne>(),
    ),
    // What the court's screen asks of each package ready to file (0269): a read that fails leaves the steps as before.
    sheetsOf(
      supabase,
      filings.filter((filing) => filing.status === "ready").map((filing) => filing.id),
    ),
  ]);
  // The latest lookup in the court's system of each filing that may be there (0314), and the batch in course of each
  // filing on a court's screen (0316).
  const unknowns = [...byOne.values()].some((one) => one.submission?.status === "unknown");
  const [lookups, batches, mine] = await Promise.all([
    lookupsOf(
      supabase,
      [...byOne.values()].flatMap((one) => (one.submission?.status === "unknown" ? [one.submission.id] : [])),
    ),
    batchesOf(
      supabase,
      [...byOne.values()].flatMap((one) =>
        one.submission &&
        (one.submission.channel === "browser" || one.submission.channel === "extension") &&
        ["owed", "claimed", "confirming", "sending"].includes(one.submission.status)
          ? [one.submission.id]
          : [],
      ),
    ),
    // The viewer's own extension, read only where a filing may be at the court (0317).
    unknowns ? viewerExtension(supabase, firmId, viewerId) : Promise.resolve(null),
  ]);
  return filings.map((filing) => {
    const one = byOne.get(filing.id) ?? null;
    return {
      ...filing,
      blocker: filing.status === "filed" ? filing.blocker : (blockers.get(filing.proceedingId) ?? null),
      held: filing.status === "filed" ? null : packageHeld(holds.get(filing.id)),
      byOne: one
        ? {
            ...one,
            screen: screens(filing),
            lookup: one.submission ? (lookups.get(one.submission.id) ?? null) : null,
            batch: one.submission ? (batches.get(one.submission.id) ?? null) : null,
            extension: one.submission?.status === "unknown" && signs.has(filing.proceedingId) ? mine : null,
          }
        : null,
      sheet: sheets.get(filing.id) ?? null,
    };
  });
}

/** The sheet of each package ready to file (0269), by package; one that could not be read is left out. */
async function sheetsOf(supabase: SupabaseClient, packageIds: string[]): Promise<Map<string, FilingSheetData>> {
  const read = await Promise.all(
    packageIds.map((id) =>
      supabase.rpc("filing_package_sheet", { target_package: id }).then(
        ({ data, error }) => (error ? null : filingSheetOf(data)),
        () => null,
      ),
    ),
  );
  return new Map(
    read.flatMap((sheet, index) =>
      sheet && sheet.packageId === packageIds[index] ? [[sheet.packageId, sheet] as const] : [],
    ),
  );
}

type ScreenSystemRow = { key: string; court: string; system: string; name: string; ways: string[] | null };

/**
 * What a package of the case needs to go on its court's screen (0263, 0264), read under the person's session: the
 * screen system of its court, the firm's way, and the way each lawyer of its lawsuit chose there (the team reads how
 * each lawyer files: a case says it). A read that fails names no screen: the card is left as it was.
 */
async function screenFilingOf(
  supabase: SupabaseClient,
  firmId: string,
  caseId: string,
  viewerId: string | null,
): Promise<(filing: { court: string; system: string; proceedingId: string }) => ScreenFilingFacts | null> {
  const none = () => null;
  try {
    const [systems, firmWay, lawyerWays, lawyers] = await Promise.all([
      supabase.from("court_screen_systems").select("key, court, system, name, ways"),
      supabase.from("firm_filing_ways").select("way").eq("org_id", firmId).maybeSingle(),
      supabase.from("lawyer_filing_ways").select("user_id, system_key, way").eq("org_id", firmId),
      supabase
        .from("proceeding_lawyers")
        .select("proceeding_id, user_id, proceedings!inner(case_id)")
        .eq("org_id", firmId)
        .eq("proceedings.case_id", caseId),
    ]);
    if (systems.error || firmWay.error || lawyerWays.error || lawyers.error) return none;
    const bySystem = new Map(
      ((systems.data ?? []) as ScreenSystemRow[]).map((row) => [`${row.court}/${row.system}`, row] as const),
    );
    const wayOf = new Map(
      ((lawyerWays.data ?? []) as { user_id: string; system_key: string; way: string }[]).flatMap((row) =>
        isWay(row.way) ? [[`${row.user_id}/${row.system_key}`, row.way] as const] : [],
      ),
    );
    const firm: Way | null = isWay(firmWay.data?.way) ? firmWay.data.way : null;
    const signers = (lawyers.data ?? []) as { proceeding_id: string; user_id: string }[];
    return (filing) => {
      const row = bySystem.get(`${filing.court}/${filing.system}`);
      if (!row) return null;
      return {
        key: row.key,
        name: row.name,
        ways: row.ways ?? [],
        firmWay: firm,
        lawyers: signers
          .filter((signer) => signer.proceeding_id === filing.proceedingId)
          .map((signer) => ({ userId: signer.user_id, way: wayOf.get(`${signer.user_id}/${row.key}`) ?? null })),
        viewerId,
      };
    };
  } catch {
    return none;
  }
}

/** What keeps each lawsuit named from being filed now, by lawsuit. Throws when it could not be read. */
async function blockersOf(
  supabase: SupabaseClient,
  firmId: string,
  proceedingIds: string[],
): Promise<Map<string, string>> {
  if (proceedingIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc("filing_blockers", {
    target_org: firmId,
    target_proceedings: [...new Set(proceedingIds)],
  });
  if (error) throw new Error("what blocks a filing could not be read");
  return new Map(
    ((data ?? []) as { proceeding_id: string; code: string }[]).map((row) => [row.proceeding_id, row.code]),
  );
}

/**
 * What holds each package named, by package (0288, `filing_package_holds`): built for the lawsuit as it was, what
 * holds its lawsuit, or a contact the court's screen asks and the case lacks. Throws when it could not be read.
 */
async function holdsOf(supabase: SupabaseClient, firmId: string, packageIds: string[]): Promise<Map<string, string>> {
  if (packageIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc("filing_package_holds", {
    target_org: firmId,
    target_packages: [...new Set(packageIds)],
  });
  if (error) throw new Error("what holds a package could not be read");
  return new Map(((data ?? []) as { package_id: string; code: string }[]).map((row) => [row.package_id, row.code]));
}

/** A package in the firm's filing queue, with the case it belongs to. */
export type QueuedFiling = {
  id: string;
  caseId: string;
  caseSeq: number | null;
  client: string;
  court: string;
  system: string;
  kind: "juizado" | "comum" | null;
  comarca: string | null;
  status: "requested" | "ready" | "failed";
  files: number;
  requestedLabel: string;
  /** When it was asked for, as the database wrote it: what the queue is ordered by. */
  requestedAt: string;
  /**
   * What holds the package now (0288, `filing_package_hold`): built for the lawsuit as it was, what holds its
   * lawsuit, or a contact the court's screen asks and the case lacks. It waits for that before it is filed.
   */
  blocker: string | null;
  /**
   * Its filing may already be at the court, the court's answer never read (`mayBeAtCourt`): a lawyer looks there
   * before anything goes again, so it is never said ready to file.
   */
  atCourt: boolean;
  /**
   * Where ONE's own filing of it stands (0316, `oneFilingOf`): with ONE, filed with no number, or back with the
   * lawyer. One with ONE or filed is never said ready to file: ONE files it, or the receipt is what is owed.
   */
  oneFiling: OneFiling | null;
  /** Where the court's system takes the files signed: how ONE's signature of them stands. */
  signature: FilingSignature["status"] | null;
};

type QueueRow = {
  id: string;
  case_id: string;
  proceeding_id: string;
  court: string;
  system: string;
  status: string;
  requested_at: string;
  signature_status: string | null;
  filing_package_items: Embedded<{ id: string }>;
  filing_submissions: Embedded<{ status: string }>;
  proceedings: Embedded<{ kind: string; comarca: string | null }>;
  cases: Embedded<{
    seq: number;
    case_parties: Embedded<{ role: string; guardian_id: string | null; people: Embedded<{ full_name: string }> }>;
  }>;
};

/** The firm's packages that wait: being built, ready for the lawyer, or failed. The oldest first. */
export async function loadFilingQueue(
  supabase: SupabaseClient,
  firmId: string,
  timeZone: string | null | undefined,
  module: string | null = null,
): Promise<{ rows: QueuedFiling[]; truncated: boolean; cloudSigning: boolean }> {
  // Every package is of a case; under a module (0078), only the packages of that module's cases.
  let query = supabase
    .from("filing_packages")
    .select(
      "id, case_id, proceeding_id, court, system, status, requested_at, signature_status, filing_package_items(id), filing_submissions(status), proceedings(kind, comarca), cases!inner(seq, module, status, case_parties(role, guardian_id, people(full_name)))",
    )
    .eq("org_id", firmId)
    .in("status", ["requested", "ready", "failed"])
    // A case closed or declined files nothing: the home's count leaves it out the same way (`firm_today`, 0316).
    .not("cases.status", "in", "(closed,declined)");
  if (module) query = query.eq("cases.module", module);
  const { data, error } = await query.order("requested_at", { ascending: true }).limit(QUEUE_SHOWN + 1);
  if (error) throw new Error("the filing queue could not be read");
  const raw = (data ?? []) as QueueRow[];
  // What holds each package, the same rule the case and ONE's own filing read (0288): never said ready while held.
  const holds = await holdsOf(
    supabase,
    firmId,
    raw.slice(0, QUEUE_SHOWN).map((row) => row.id),
  );
  const rows = raw.slice(0, QUEUE_SHOWN).flatMap((row): QueuedFiling[] => {
    if (row.status !== "requested" && row.status !== "ready" && row.status !== "failed") return [];
    const found = one(row.cases);
    const parties = many(found?.case_parties ?? null);
    // The case is named by its first adult claimant; with only minors, by who answers for them.
    const named =
      parties.find((party) => party.role === "claimant" && !party.guardian_id) ??
      parties.find((party) => party.role === "guardian") ??
      parties[0];
    const proceeding = one(row.proceedings);
    return [
      {
        id: row.id,
        caseId: row.case_id,
        caseSeq: found?.seq ?? null,
        client: one(named?.people ?? null)?.full_name ?? "",
        court: row.court,
        system: row.system,
        kind: proceeding?.kind === "juizado" || proceeding?.kind === "comum" ? proceeding.kind : null,
        comarca: proceeding?.comarca ?? null,
        status: row.status,
        files: many(row.filing_package_items).length,
        requestedLabel: momentLabel(row.requested_at, timeZone),
        requestedAt: row.requested_at,
        blocker: holds.get(row.id) ?? null,
        atCourt: mayBeAtCourt(row.status, many(row.filing_submissions)[0]?.status),
        oneFiling: oneFilingOf(row.status, many(row.filing_submissions)[0]?.status),
        signature: (SIGNATURE_STATUSES as readonly string[]).includes(row.signature_status ?? "")
          ? (row.signature_status as FilingSignature["status"])
          : null,
      },
    ];
  });
  return { rows, truncated: raw.length > QUEUE_SHOWN, cloudSigning: await cloudSigningOffered(supabase) };
}
