import "server-only";

import type { ReferredColleague } from "@/lib/conversations/routing";
import { formatPhoneBr } from "@flyee/fields";
import { formatOab, type OabState } from "@flyee/rules/oab";
import { chooseColleague } from "@flyee/rules/referral";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The colleague ONE refers for an area the firm does not attend (0340, M7's item D), read with the backend's client:
 * the conversation's routing and the Atendente page's test phone choose the same way.
 */

type ColleagueRow = {
  id: string;
  name: string;
  oab_uf: string;
  oab_number: string;
  city: string;
  phone: string | null;
  email: string | null;
};

export type Referral = { colleagueId: string; chosenBy: "city" | "state" | "first"; said: ReferredColleague };

/**
 * The colleague of an area, by `@flyee/rules/referral`: the one of the city the person said, else of the state of
 * their WhatsApp number (none on the test phone), else the first of the firm's list. None when the firm registered
 * none for the area, or the colleagues could not be read.
 */
export async function colleagueForReferral(
  service: SupabaseClient,
  orgId: string,
  areaKey: string,
  said: { city: string | null; whatsapp: string | null },
): Promise<Referral | null> {
  const { data: areas, error } = await service
    .from("firm_colleague_areas")
    .select("colleague_id")
    .eq("org_id", orgId)
    .eq("law_area", areaKey);
  if (error) return null;
  const ids = ((areas ?? []) as { colleague_id: string }[]).map((row) => row.colleague_id);
  if (ids.length === 0) return null;
  const { data: rows, error: readError } = await service
    .from("firm_colleagues")
    .select("id, name, oab_uf, oab_number, city, phone, email")
    .eq("org_id", orgId)
    .is("removed_at", null)
    .in("id", ids)
    .order("position")
    .order("created_at");
  if (readError) return null;
  const choice = chooseColleague(
    ((rows ?? []) as ColleagueRow[]).map((row) => ({ id: row.id, city: row.city, state: row.oab_uf, row })),
    said,
  );
  if (!choice) return null;
  const { row } = choice.colleague;
  const contact = row.phone ? formatPhoneBr(row.phone) : (row.email ?? "");
  if (!contact) return null;
  return {
    colleagueId: row.id,
    chosenBy: choice.chosenBy,
    said: {
      name: row.name,
      oab: formatOab({ uf: row.oab_uf as OabState, number: row.oab_number }),
      city: row.city,
      contact,
    },
  };
}
