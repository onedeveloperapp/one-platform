/**
 * The versions of the lawyer's extension (0317), compared number by number: ONE's backend gives no batch and no lookup
 * to one below the least version, and the lawyer's settings say to update it. Pure.
 */

/** A version as three numbers (`0.6.0`), or null when it is not one. */
export function versionParts(raw: unknown): [number, number, number] | null {
  if (typeof raw !== "string") return null;
  const match = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(raw.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/**
 * Whether a version is below the least one, number by number (as text, `0.10.0` would come before `0.9.0`): no
 * version said is below any; no least version, nothing is.
 */
export function versionBelow(version: unknown, minimum: unknown): boolean {
  const least = versionParts(minimum);
  if (!least) return false;
  const parts = versionParts(version);
  if (!parts) return true;
  for (let index = 0; index < 3; index += 1) {
    if ((parts[index] ?? 0) !== (least[index] ?? 0)) return (parts[index] ?? 0) < (least[index] ?? 0);
  }
  return false;
}
