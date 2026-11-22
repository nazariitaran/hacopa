import { HacopaError } from "./errors.ts";

// A rank is an integer part, then an optional fraction, in base-62 digits that sort in ASCII order.
// The integer part's first character gives its digit count: "a" one, "b" two, up to "z"; "Z" down
// to "A" count the same way below "a0". So "a0" < "a0V" < "a1" < "az" < "b00" byte by byte, and an
// append increments the integer part, which stays short for millions of tickets.

export const RANK_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** The rank of the first ticket in an empty order. */
export const FIRST_RANK = "a0";

const ZERO = RANK_DIGITS[0] as string;

function integerLength(head: string): number {
  if (head >= "a" && head <= "z") return head.charCodeAt(0) - "a".charCodeAt(0) + 2;
  if (head >= "A" && head <= "Z") return "Z".charCodeAt(0) - head.charCodeAt(0) + 2;
  throw invalidRank();
}

function invalidRank(): HacopaError {
  return new HacopaError("unexpected", "a ticket rank is not a valid key");
}

/** Splits a rank into its integer part and its fraction, and refuses a malformed one. */
export function rankParts(rank: string): { integer: string; fraction: string } {
  const length = integerLength(rank.charAt(0));
  if (rank.length < length) throw invalidRank();
  for (const char of rank.slice(1)) if (!RANK_DIGITS.includes(char)) throw invalidRank();
  const integer = rank.slice(0, length);
  const fraction = rank.slice(length);
  if (fraction.endsWith(ZERO)) throw invalidRank();
  return { integer, fraction };
}

/** The next integer part, or undefined after the largest one. */
function incremented(integer: string): string | undefined {
  const head = integer.charAt(0);
  const digits = integer.slice(1).split("");
  for (let at = digits.length - 1; at >= 0; at--) {
    const value = RANK_DIGITS.indexOf(digits[at] as string);
    if (value < RANK_DIGITS.length - 1) {
      digits[at] = RANK_DIGITS[value + 1] as string;
      return head + digits.join("");
    }
    digits[at] = ZERO;
  }
  if (head === "Z") return `a${ZERO}`;
  if (head === "z") return undefined;
  const next = String.fromCharCode(head.charCodeAt(0) + 1);
  return next > "a" ? next + digits.join("") + ZERO : next + digits.slice(1).join("");
}

/** A rank after `last`, or the first rank when the order is empty. */
export function rankAfter(last: string | null): string {
  if (last === null) return FIRST_RANK;
  const next = incremented(rankParts(last).integer);
  if (next === undefined) throw new HacopaError("unexpected", "no rank is left after the last one");
  return next;
}
