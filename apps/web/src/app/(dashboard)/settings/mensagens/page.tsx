import MessagesView, { type MessagesState } from "./messages-view";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";

import type { SecondFactorState } from "@/lib/ai/approvals";
import { isManager } from "@/lib/firm/roles";
import { getMemberContext } from "@/lib/member/context";
import { firmNotices } from "@/lib/notices/facts";
import { IMPERSONATION_MARKER_COOKIE } from "@flyee/auth";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("product");
  return { title: t("settings-messages") };
}

/**
 * /settings/mensagens: the notices of a client's own lawsuit (0038), which who manages the firm turns on with the
 * second factor. The words of the conversation (0191) are on the Atendente page since M7's round 3 (item B).
 */
async function loadMessages(): Promise<MessagesState> {
  const context = await getMemberContext();
  if (!context) return { kind: "unavailable" };
  if (!context.firm) return { kind: "no-firm" };
  const [cookieStore, notices, assurance] = await Promise.all([
    cookies(),
    firmNotices(context.supabase, context.firm.id).catch(() => null),
    context.supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  const supportVisit = cookieStore.has(IMPERSONATION_MARKER_COOKIE);
  const secondFactor: SecondFactorState =
    assurance.data?.currentLevel === "aal2" ? "ok" : assurance.data?.nextLevel === "aal2" ? "challenge" : "missing";
  return {
    kind: "ready",
    notices: notices ? { notices, manager: isManager(context.firm.role), supportVisit, secondFactor } : null,
  };
}

export default async function SettingsMessagesPage() {
  return <MessagesView state={await loadMessages()} />;
}
