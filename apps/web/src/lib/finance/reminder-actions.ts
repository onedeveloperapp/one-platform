"use server";

import { revalidatePath } from "next/cache";

import { getMemberContext } from "@/lib/member/context";

/**
 * What a person of the books says of the reminders of payment (migration 0321): how the client pays the firm (who
 * configures the books), and, of one bill, whom it reminds, the link of this bill, or that it is not to be reminded
 * (who operates the books). Each with the second factor; the rules and the audit are the database's.
 */

export type ReminderResult = { ok: true; code: string } | { ok: false; code: string; field?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function answerOf(data: unknown, error: { message: string } | null): ReminderResult {
  if (error) return { ok: false, code: "failed" };
  const answer = (data ?? {}) as { ok?: boolean; code?: string; field?: string };
  return answer.ok === true
    ? { ok: true, code: answer.code ?? "saved" }
    : { ok: false, code: answer.code ?? "failed", field: answer.field };
}

export async function saveFirmPaymentInfo(fields: {
  pixKind: string | null;
  pixKey: string | null;
  beneficiary: string | null;
  link: string | null;
}): Promise<ReminderResult> {
  const context = await getMemberContext();
  if (!context?.firm) return { ok: false, code: "not_authorized" };
  const { data, error } = await context.supabase.rpc("save_firm_payment_info", {
    target_org: context.firm.id,
    fields: {
      pix_kind: fields.pixKind ? String(fields.pixKind).slice(0, 20) : null,
      pix_key: fields.pixKey ? String(fields.pixKey).slice(0, 140) : null,
      beneficiary: fields.beneficiary ? String(fields.beneficiary).slice(0, 140) : null,
      link: fields.link ? String(fields.link).slice(0, 320) : null,
    },
  });
  const result = answerOf(data, error);
  if (result.ok) {
    revalidatePath("/financeiro/configuracao");
    revalidatePath("/settings/mensagens");
  }
  return result;
}

export async function setBillReminder(
  billId: string,
  fields: { personId?: string | null; payLink?: string | null; remind?: boolean; reason?: string | null },
): Promise<ReminderResult> {
  const context = await getMemberContext();
  if (!context?.firm || !UUID.test(billId)) return { ok: false, code: "not_found" };
  if (fields.personId && !UUID.test(fields.personId)) return { ok: false, code: "invalid_data", field: "person_id" };
  const sent: Record<string, unknown> = {};
  if (fields.personId !== undefined) sent.person_id = fields.personId;
  if (fields.payLink !== undefined) sent.pay_link = fields.payLink ? String(fields.payLink).slice(0, 320) : null;
  if (fields.remind !== undefined) {
    sent.remind = fields.remind === true;
    if (fields.remind === false) sent.reason = String(fields.reason ?? "").slice(0, 320);
  }
  const { data, error } = await context.supabase.rpc("set_bill_reminder", { target_bill: billId, fields: sent });
  const result = answerOf(data, error);
  if (result.ok) revalidatePath("/financeiro/contas");
  return result;
}
