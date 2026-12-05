import "server-only";

import { agendaSweeps } from "@/lib/agenda/digest-work";
import { aiHealthSweeps } from "@/lib/ai/health";
import { aiSweeps } from "@/lib/ai/jobs";
import { areaScriptSweeps } from "@/lib/areas/script-work";
import { backupSweeps } from "@/lib/backup-jobs";
import { billingSweeps } from "@/lib/billing-jobs";
import { usageSweeps } from "@/lib/billing-usage-work";
import { filingWaitsSweeps } from "@/lib/cases/filing-waits-work";
import { caseSweeps } from "@/lib/cases/jobs";
import { pieceSweeps } from "@/lib/cases/pieces-work";
import { chatwootSweeps } from "@/lib/chatwoot/jobs";
import { connectionSweeps } from "@/lib/connections/jobs";
import { leadFollowupSweeps } from "@/lib/conversations/followup-work";
import { conversationSweeps } from "@/lib/conversations/jobs";
import { meetingReminderSweeps } from "@/lib/conversations/meeting-reminders-work";
import { referralSweeps } from "@/lib/conversations/referral-work";
import { amountSweeps } from "@/lib/courts/amount-work";
import { courtSweeps } from "@/lib/courts/jobs";
import { outcomeSweeps } from "@/lib/courts/outcome-work";
import { sessionSweeps } from "@/lib/courts/session-work";
import { deadlineSweeps } from "@/lib/deadlines/jobs";
import { fileCopySweeps } from "@/lib/files/copy-work";
import { fileSweeps } from "@/lib/files/jobs";
import { filingAccessSweeps } from "@/lib/filing-ways/access-asks-work";
import { filingLookupAskSweeps } from "@/lib/filing-ways/lookup-asks-work";
import { financeSweeps } from "@/lib/finance/jobs";
import { moneySweeps } from "@/lib/finance/money-work";
import { billReminderSweeps } from "@/lib/finance/reminders-work";
import { personalitySweeps } from "@/lib/firm/personality-work";
import { weeklyDigestSweeps } from "@/lib/firm/weekly-digest-work";
import { funnelSweeps } from "@/lib/funnel/funnel-work";
import { hearingBriefSweeps } from "@/lib/hearings/brief-work";
import { hearingSweeps } from "@/lib/hearings/jobs";
import { djenCaseSweeps } from "@/lib/import/djen-cases-work";
import { importSweeps } from "@/lib/import/jobs";
import type { Sweep } from "@/lib/jobs/schedule";
import { marketSweeps } from "@/lib/jurimetrics/capture";
import { leadSweeps } from "@/lib/lead-jobs";
import { librarySweeps } from "@/lib/library/jobs";
import { maintenanceSweeps } from "@/lib/maintenance-jobs";
import { moduleSweeps } from "@/lib/modules/jobs";
import { newsletterSweeps } from "@/lib/newsletter-jobs";
import { noticeSweeps } from "@/lib/notices/jobs";
import { publicationActionSweeps } from "@/lib/publications/action-work";
import { djenWatchSweeps } from "@/lib/publications/djen-watch-work";
import { publicationSweeps } from "@/lib/publications/jobs";
import { radarSweeps } from "@/lib/radar/sources-work";
import { signatureSweeps } from "@/lib/signatures/jobs";
import { popSweeps } from "@/lib/tasks/pops-work";
import { hiringSweeps } from "@/lib/team/hiring-work";
import { payrollSweeps, teamSweeps } from "@/lib/team/jobs";
import { whatsappSweeps } from "@/lib/whatsapp/jobs";

/**
 * Every sweep of the platform, in one list: the clock (`clock/main.ts`) and a round while ONE is used
 * (`lib/jobs/while-used.ts`) run from it. A sweep missing from this list never runs, whatever its file declares.
 */
export const SWEEPS: readonly Sweep[] = [
  ...whatsappSweeps,
  ...conversationSweeps,
  ...chatwootSweeps,
  ...referralSweeps,
  ...leadFollowupSweeps,
  // The reminder of a meeting with a lawyer, the day before (0350).
  ...meetingReminderSweeps,
  // ONE follows the conversations into the Funil (0336).
  ...funnelSweeps,
  ...caseSweeps,
  ...filingWaitsSweeps,
  ...filingAccessSweeps,
  ...filingLookupAskSweeps,
  ...pieceSweeps,
  ...marketSweeps,
  ...noticeSweeps,
  ...deadlineSweeps,
  ...popSweeps,
  // Equipe's upkeep (0322, 0323): the access ended on an exit's day, the documents never kept.
  ...teamSweeps,
  ...payrollSweeps,
  // The résumés ONE reads for the vacancies, and the ones never kept (0324).
  ...hiringSweeps,
  ...hearingSweeps,
  ...hearingBriefSweeps,
  ...publicationSweeps,
  ...publicationActionSweeps,
  ...djenWatchSweeps,
  ...courtSweeps,
  ...sessionSweeps,
  ...librarySweeps,
  ...signatureSweeps,
  ...aiSweeps,
  ...aiHealthSweeps,
  ...fileSweeps,
  ...fileCopySweeps,
  ...connectionSweeps,
  ...importSweeps,
  ...djenCaseSweeps,
  ...financeSweeps,
  // The reminders of payment of the firm's bills to receive, in its name (0321).
  ...billReminderSweeps,
  ...outcomeSweeps,
  ...amountSweeps,
  // The Radar's public counts (0319): the bar's table of lawyers and the IBGE's population.
  ...radarSweeps,
  ...agendaSweeps,
  ...weeklyDigestSweeps,
  // The firm's profile, written by ONE (0272).
  ...personalitySweeps,
  // The script of each area of the firm, written by ONE (0273).
  ...areaScriptSweeps,
  ...moneySweeps,
  ...billingSweeps,
  ...usageSweeps,
  ...leadSweeps,
  ...newsletterSweeps,
  ...maintenanceSweeps,
  ...backupSweeps,
  // The sweeps of the modules installed (lib/modules/jobs.ts).
  ...moduleSweeps,
];
