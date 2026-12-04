import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * How the firm's client pays it (migration 0321): the Pix key the firm already uses, of its kind, the name the bank
 * shows, and a link of payment. What the reminder of payment writes; nothing of it moves money. Pure but for its read.
 */
export const PIX_KINDS = ["cnpj", "cpf", "email", "phone", "random"] as const;
export type PixKind = (typeof PIX_KINDS)[number];
export const isPixKind = (value: unknown): value is PixKind => (PIX_KINDS as readonly unknown[]).includes(value);

export type FirmPaymentInfo = {
  pixKind: PixKind | null;
  pixKey: string | null;
  beneficiary: string | null;
  link: string | null;
};

/** A Pix key as a person reads it: a CNPJ and a CPF with their dots, the rest as kept. */
export function pixKeyWords(kind: PixKind | null, key: string | null): string | null {
  if (!key) return null;
  if (kind === "cnpj" && /^\d{14}$/.test(key))
    return key.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (kind === "cpf" && /^\d{11}$/.test(key)) return key.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return key;
}

/** The firm's way to pay, or null when it gave none; "error" when it could not be read. */
export async function readFirmPaymentInfo(
  supabase: SupabaseClient,
  firmId: string,
): Promise<FirmPaymentInfo | null | "error"> {
  const { data, error } = await supabase
    .from("firm_payment_info")
    .select("pix_kind, pix_key, beneficiary, link")
    .eq("org_id", firmId)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const row = data as {
    pix_kind: string | null;
    pix_key: string | null;
    beneficiary: string | null;
    link: string | null;
  };
  return {
    pixKind: isPixKind(row.pix_kind) ? row.pix_kind : null,
    pixKey: row.pix_key,
    beneficiary: row.beneficiary,
    link: row.link,
  };
}
