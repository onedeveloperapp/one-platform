import { loadAttendant } from "./attendant-state";
import { attendantTabOf } from "./attendant-tabs";
import AttendantView from "./attendant-view";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("product");
  return { title: t("attendant-title") };
}

/**
 * /atendimento/atendente (M7's round 3, item B, the canvas the owner agreed with on 2026-12-04): who answers for the
 * firm on its WhatsApp, in one page beside the conversations. Its name, how it speaks, the areas it attends and the
 * colleagues it refers for the others, the words it says, what it decides alone, each lawyer's hours for meetings,
 * and, for who manages it, a test phone that only simulates. The tab is in the address (`?aba=`).
 */
export default async function AttendantPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  const { aba } = await searchParams;
  return <AttendantView state={await loadAttendant()} tab={attendantTabOf(Array.isArray(aba) ? aba[0] : aba)} />;
}
