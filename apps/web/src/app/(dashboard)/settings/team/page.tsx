import { redirect } from "next/navigation";

/**
 * /settings/team moved to Equipe (migration 0322, the owner's canvas of 2026-12-03: Equipe left the settings and is a
 * section of the menu). An old link keeps its query (the PSC's answer, the case to go back to) on the way there.
 */
export default async function TeamPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string") query.set(key, value);
  }
  const rest = query.toString();
  redirect(rest ? `/equipe?${rest}` : "/equipe");
}
