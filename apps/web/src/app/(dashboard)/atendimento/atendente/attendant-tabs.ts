/** The Atendente page's tabs, in their order, as the address names them (`?aba=`). */
export const ATTENDANT_TABS = ["perfil", "areas", "mensagens", "sozinho", "horarios"] as const;

export type AttendantTab = (typeof ATTENDANT_TABS)[number];

export const attendantTabOf = (asked: string | undefined): AttendantTab =>
  ATTENDANT_TABS.find((key) => key === asked) ?? "perfil";
