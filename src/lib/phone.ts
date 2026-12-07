/**
 * Phone numbers as typed into Salesforce, in any shape ("054-1234567", "0541234567", "+972 54…",
 * "972541234567", sometimes with words around them), turned into a dialable `tel:` link.
 * Pure, so the call buttons and the plain links agree (phone.test.ts).
 */

/** The number as an international string (+972… for Israel), or null when it does not look like a number. */
export function dialable(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const plus = raw.trim().startsWith("+");
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  if (digits.startsWith("972")) {
    const rest = digits.slice(3).replace(/^0/, "");
    return rest.length >= 8 && rest.length <= 9 ? `+972${rest}` : null;
  }
  if (plus) return `+${digits}`;
  if (/^0\d{8,9}$/.test(digits)) return `+972${digits.slice(1)}`;
  return null;
}

/** A `tel:` href for the number, or null (then no link and no button). */
export function telHref(raw: string | null | undefined): string | null {
  const n = dialable(raw);
  return n ? `tel:${n}` : null;
}

/** The numbers that can be dialled, each once (compared by the number dialled), in the order given. */
export function uniquePhones(raws: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of raws) {
    const n = dialable(raw);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(raw!.trim());
  }
  return out;
}
