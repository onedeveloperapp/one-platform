/**
 * Who speaks for the firm in a conversation (M7, item B; migration 0340): the firm's virtual assistant, by the name
 * the firm gave it or by none. With or without a name it always says it is the assistant, and never speaks as a
 * person of the team. No article goes before a name, since a name does not say whether it takes "a" or "o".
 */

/** "Clara, assistente virtual do escritório Souza Advogados", or, with no name, "o assistente virtual do escritório ...". */
export function assistantWho(firm: string, attendant: string | null | undefined): string {
  const office = firm.trim() ? `do escritório ${firm.trim()}` : "do escritório";
  const name = (attendant ?? "").trim();
  return name ? `${name}, assistente virtual ${office}` : `o assistente virtual ${office}`;
}

/** ONE's first words to somebody it did not present itself to yet. */
export function openingText(firm: string, attendant: string | null | undefined): string {
  return `Oi, aqui é ${assistantWho(firm, attendant)}.`;
}

/** Whether a text already says who speaks (a firm's own words may present the assistant themselves). */
export function presentsAssistant(body: string): boolean {
  return /assistente virtual/i.test(body);
}

/** A first message to somebody ONE did not present itself to: the presentation, then the message. */
export function presented(body: string, firm: string, attendant: string | null | undefined): string {
  return presentsAssistant(body) ? body : `${openingText(firm, attendant)} ${body}`;
}
