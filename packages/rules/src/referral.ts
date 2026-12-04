/**
 * Which colleague ONE refers (M7, item D; migration 0340): when somebody writes about an area the firm does not
 * attend and the firm registered colleagues for it, ONE passes the contact of one of them. With more than one, the one
 * of the city the person said; with no city, the one of the state of the person's phone (its area code); with
 * neither, the first of the firm's list.
 */

export const REFERRAL_RULE = "referral-v1";

/**
 * The state of each area code of a Brazilian phone (Anatel's plan). Some codes cross a border (61 also serves towns
 * of Goiás around Brasília): a code says the state it is numbered in.
 */
const AREA_CODE_STATE: Record<string, string> = {
  "11": "SP",
  "12": "SP",
  "13": "SP",
  "14": "SP",
  "15": "SP",
  "16": "SP",
  "17": "SP",
  "18": "SP",
  "19": "SP",
  "21": "RJ",
  "22": "RJ",
  "24": "RJ",
  "27": "ES",
  "28": "ES",
  "31": "MG",
  "32": "MG",
  "33": "MG",
  "34": "MG",
  "35": "MG",
  "37": "MG",
  "38": "MG",
  "41": "PR",
  "42": "PR",
  "43": "PR",
  "44": "PR",
  "45": "PR",
  "46": "PR",
  "47": "SC",
  "48": "SC",
  "49": "SC",
  "51": "RS",
  "53": "RS",
  "54": "RS",
  "55": "RS",
  "61": "DF",
  "62": "GO",
  "64": "GO",
  "63": "TO",
  "65": "MT",
  "66": "MT",
  "67": "MS",
  "68": "AC",
  "69": "RO",
  "71": "BA",
  "73": "BA",
  "74": "BA",
  "75": "BA",
  "77": "BA",
  "79": "SE",
  "81": "PE",
  "87": "PE",
  "82": "AL",
  "83": "PB",
  "84": "RN",
  "85": "CE",
  "88": "CE",
  "86": "PI",
  "89": "PI",
  "91": "PA",
  "93": "PA",
  "94": "PA",
  "92": "AM",
  "97": "AM",
  "95": "RR",
  "96": "AP",
  "98": "MA",
  "99": "MA",
};

/**
 * The area code of a Brazilian phone. A WhatsApp id always carries its country (`5562999990000`): with `withCountry`,
 * a number that does not start with Brazil's 55 is of another country. A number a person typed has no country
 * (`(62) 99999-0000`). Null for another country's number or a code no state is numbered in.
 */
export function areaCodeOf(phone: string | null | undefined, withCountry = false): string | null {
  const digits = String(phone ?? "").replace(/\D/g, "");
  let national = digits;
  if (withCountry) {
    if (!digits.startsWith("55")) return null;
    national = digits.slice(2);
  }
  if (national.length !== 10 && national.length !== 11) return null;
  const code = national.slice(0, 2);
  return code in AREA_CODE_STATE ? code : null;
}

/** The state a phone's area code is numbered in, or null (`withCountry`: as `areaCodeOf`). */
export function stateOfPhone(phone: string | null | undefined, withCountry = false): string | null {
  const code = areaCodeOf(phone, withCountry);
  return code ? AREA_CODE_STATE[code] : null;
}

/** A city's name as two people write it alike: no accents, no case, single spaces. */
export function cityKey(city: string | null | undefined): string {
  return String(city ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type ReferableColleague = {
  id: string;
  /** The city where the colleague works. */
  city: string;
  /** The state of the colleague's bar registration. */
  state: string;
};

export type ReferralChoice<T extends ReferableColleague> = {
  colleague: T;
  /** Why this one: the city the person said, the state of their phone, or the list. */
  chosenBy: "city" | "state" | "first";
};

/**
 * The colleague ONE refers, among the area's in the firm's order: the first of the city the person said, else the
 * first of the state of their WhatsApp number, else the first. Null with no colleague.
 */
export function chooseColleague<T extends ReferableColleague>(
  colleagues: readonly T[],
  said: { city?: string | null; whatsapp?: string | null },
): ReferralChoice<T> | null {
  if (colleagues.length === 0) return null;
  const city = cityKey(said.city);
  if (city) {
    const ofCity = colleagues.find((colleague) => cityKey(colleague.city) === city);
    if (ofCity) return { colleague: ofCity, chosenBy: "city" };
  }
  const state = stateOfPhone(said.whatsapp, true);
  if (state) {
    const ofState = colleagues.find((colleague) => colleague.state === state);
    if (ofState) return { colleague: ofState, chosenBy: "state" };
  }
  return { colleague: colleagues[0], chosenBy: "first" };
}
