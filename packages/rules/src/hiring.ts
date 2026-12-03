/**
 * What a vacancy's criterion may not ask (item L of M7, the owner's decisions of 2026-12-03). A firm's vacancy lists the
 * criteria ONE looks for in each candidate's résumé; a criterion is never about a reason Lei nº 9.029/1995 forbids a
 * hiring to turn on (art. 1º: sex, origin, race, colour, marital status, family situation, disability, professional
 * rehabilitation, age; art. 2º: pregnancy), a sensitive datum of the LGPD (art. 5º, II, and art. 11: religion, political
 * or union affiliation, health, sex life), how the person looks, or the résumé's photo, which ONE never reads. This
 * rule reads the criterion's words and says the first such reason it finds, with the words that showed it: the screen
 * asks the firm to take the criterion out before the vacancy is published. A vacancy that is affirmative (for Black
 * people, for people with a disability) says so in its text, never as a criterion ONE screens a résumé for, since the
 * résumé is never read for it. It reads words, so it can miss a reason written in other words and the AI's own
 * instructions forbid the same reasons; it never decides who is hired. Pure.
 */
export const HIRING_RULE_VERSION = "vaga-v1";

export const PROTECTED_FACTORS = [
  "idade",
  "sexo",
  "origem",
  "raca_cor",
  "estado_civil",
  "situacao_familiar",
  "deficiencia",
  "reabilitacao",
  "saude",
  "religiao",
  "politica_sindicato",
  "orientacao_sexual",
  "aparencia",
  "foto",
] as const;
export type ProtectedFactor = (typeof PROTECTED_FACTORS)[number];

/** The reasons an affirmative vacancy may name in its text, though never as a criterion. */
export const AFFIRMATIVE_FACTORS: readonly ProtectedFactor[] = ["raca_cor", "deficiencia"];

/** Lower case, no accents, one space between words: the criterion as the patterns read it. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// What follows a number of years when they are of experience, not of age.
const NOT_AGE = String.raw`(?!\s+(?:de|em|na|no)\s+(?:experiencia|pratica|atuacao|formad|formacao|carreira|oab|inscricao|mercado|escritorio|advocacia|profissao|area))`;

const PATTERNS: readonly { factor: ProtectedFactor; pattern: RegExp }[] = [
  { factor: "idade", pattern: /\bidade\b/ },
  {
    factor: "idade",
    pattern: new RegExp(
      String.raw`\b(?:ate|entre|acima de|abaixo de|maior(?:es)? de|menor(?:es)? de|no maximo|no minimo)\s+\d{2}\s+(?:e|a)?\s*(?:\d{2}\s+)?anos\b${NOT_AGE}`,
    ),
  },
  { factor: "idade", pattern: new RegExp(String.raw`\b\d{2}\s+a\s+\d{2}\s+anos\b${NOT_AGE}`) },
  { factor: "idade", pattern: /\bjove(?:m|ns)\b|\bnascid[oa]s?\s+(?:apos|antes|entre|depois)\b/ },
  { factor: "sexo", pattern: /\bsexo\b|\bgenero\s+(?:masculino|feminino)\b/ },
  {
    factor: "sexo",
    pattern: /\b(?:somente|apenas|preferencialmente|so|exclusivamente)\s+(?:homens?|mulheres?|masculino|feminino|candidatas|rapazes|mocas)\b/,
  },
  { factor: "sexo", pattern: /^(?:homem|homens|mulher|mulheres|masculino|feminino|rapaz|moca)$/ },
  { factor: "origem", pattern: /\b(?:naturalidade|nacionalidade|natural de|nascid[oa]s?\s+em|sotaque)\b/ },
  { factor: "raca_cor", pattern: /\b(?:raca|etnia|etnico|cor da pele|brancos?|brancas?|negros?|negras?|pardos?|pardas?|indigenas?)\b/ },
  { factor: "estado_civil", pattern: /\b(?:estado civil|solteir[oa]s?|casad[oa]s?|divorciad[oa]s?|viuv[oa]s?|uniao estavel)\b/ },
  {
    factor: "situacao_familiar",
    pattern: /\b(?:situacao familiar|(?:sem|com|ter|nao ter|possuir|nao possuir)\s+filhos|gravid[ae]z?|gestantes?|planeja(?:r)? ter filhos)\b/,
  },
  { factor: "deficiencia", pattern: /\b(?:deficiencias?|deficientes?|pcd|pessoa com deficiencia)\b/ },
  { factor: "reabilitacao", pattern: /\breabilita/ },
  {
    factor: "saude",
    pattern: /\b(?:boa saude|estado de saude|condicao de saude|problemas? de saude|historico de saude|atestado (?:medico|de saude)|doencas?|cid)\b/,
  },
  { factor: "religiao", pattern: /\b(?:religi\w*|catolic[oa]s?|evangelic[oa]s?|cristaos?|crista|espirita|umbandista)\b/ },
  { factor: "politica_sindicato", pattern: /\b(?:filiacao (?:partidaria|sindical)|partido politico|sindicalizad[oa]s?|filiad[oa] a sindicato)\b/ },
  { factor: "orientacao_sexual", pattern: /\b(?:orientacao sexual|heterossexua\w*|homossexua\w*|gays?|lesbicas?|bissexua\w*)\b/ },
  { factor: "aparencia", pattern: /\b(?:aparencia|altura|peso|magr[oa]s?|bonit[oa]s?|bem apessoad[oa]s?|estetica pessoal)\b/ },
  { factor: "foto", pattern: /\b(?:fotos?|fotografias?|selfies?|imagem pessoal)\b/ },
];

// A criterion about what the candidate knows or did ("experiência em direito da pessoa com deficiência") names a
// subject, not the candidate: only the reasons no subject carries (an age in years, a photo) are read in it.
const SUBJECT =
  /^(?:experiencia|atuacao|conhecimentos?|pratica|formacao|especializacao|pos graduacao|pos|cursos?|vivencia|dominio)\s+(?:em|de|na|no|com|sobre)\b/;
const IN_ANY_SUBJECT: readonly ProtectedFactor[] = ["idade", "foto"];

export interface ProtectedCriterion {
  factor: ProtectedFactor;
  /** The words of the criterion that showed it, as read (lower case, no accents). */
  words: string;
}

/** The first reason a vacancy's criterion may not ask, or null when it asks none of them. */
export function protectedCriterion(text: string | null | undefined): ProtectedCriterion | null {
  const read = plain(text ?? "");
  if (read === "") return null;
  const subject = SUBJECT.test(read);
  for (const { factor, pattern } of PATTERNS) {
    if (subject && !IN_ANY_SUBJECT.includes(factor)) continue;
    const match = pattern.exec(read);
    if (match) return { factor, words: match[0].trim() };
  }
  return null;
}
