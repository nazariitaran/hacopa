import { HacopaError } from "./errors.ts";

// A rank is an integer part, then an optional fraction, in base-62 digits that sort in ASCII order.
// The integer part's first character gives its digit count: "a" one, "b" two, up to "z"; "Z" down
// to "A" count the same way below "a0". So "a0" < "a0V" < "a1" < "az" < "b00" byte by byte, and an
// append increments the integer part, which stays short for millions of tickets. A key between two
// others is their midpoint, so one move writes one row: it adds a fraction digit when the integer
// parts leave no room.

export const RANK_DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** The rank of the first ticket in an empty order. */
export const FIRST_RANK = "a0";

const ZERO = RANK_DIGITS[0] as string;
const LAST = RANK_DIGITS[RANK_DIGITS.length - 1] as string;
// No key fits before the smallest integer part without a fraction, so it is not a valid key.
const SMALLEST_INTEGER = `A${ZERO.repeat(26)}`;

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
  if (fraction.endsWith(ZERO) || rank === SMALLEST_INTEGER) throw invalidRank();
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

/** The previous integer part, or undefined before the smallest one. */
function decremented(integer: string): string | undefined {
  const head = integer.charAt(0);
  const digits = integer.slice(1).split("");
  for (let at = digits.length - 1; at >= 0; at--) {
    const value = RANK_DIGITS.indexOf(digits[at] as string);
    if (value > 0) {
      digits[at] = RANK_DIGITS[value - 1] as string;
      return head + digits.join("");
    }
    digits[at] = LAST;
  }
  if (head === "a") return `Z${LAST}`;
  if (head === "A") return undefined;
  const previous = String.fromCharCode(head.charCodeAt(0) - 1);
  return previous >= "a" ? previous + digits.slice(1).join("") : previous + digits.join("") + LAST;
}

function digitValue(char: string | undefined): number {
  return char === undefined ? 0 : RANK_DIGITS.indexOf(char);
}

/** A fraction strictly between `low` and `high`; a `high` of null is one past every fraction. */
function midpoint(low: string, high: string | null): string {
  if (high !== null) {
    let common = 0;
    while ((low[common] ?? ZERO) === high[common]) common++;
    if (common > 0) return high.slice(0, common) + midpoint(low.slice(common), high.slice(common));
  }
  const lowDigit = digitValue(low[0]);
  const highDigit = high === null ? RANK_DIGITS.length : digitValue(high[0]);
  if (highDigit - lowDigit > 1) {
    return RANK_DIGITS[Math.round((lowDigit + highDigit) / 2)] as string;
  }
  if (high !== null && high.length > 1) return high.slice(0, 1);
  return (RANK_DIGITS[lowDigit] as string) + midpoint(low.slice(1), null);
}

/** A rank before `first`. */
export function rankBefore(first: string): string {
  const { integer, fraction } = rankParts(first);
  if (fraction !== "") {
    return integer === SMALLEST_INTEGER ? integer + midpoint("", fraction) : integer;
  }
  const previous = decremented(integer);
  if (previous === undefined) throw invalidRank();
  return previous === SMALLEST_INTEGER ? previous + midpoint("", null) : previous;
}

/**
 * A rank strictly between `lower` and `upper`, where null is the open end: before the first rank,
 * after the last, or the first rank of an empty order.
 */
export function rankBetween(lower: string | null, upper: string | null): string {
  if (lower === null) return upper === null ? FIRST_RANK : rankBefore(upper);
  if (upper === null) return rankAfter(lower);
  if (!(lower < upper)) {
    throw new HacopaError("unexpected", "a rank between two others needs them in order");
  }
  const low = rankParts(lower);
  const high = rankParts(upper);
  if (low.integer === high.integer) return low.integer + midpoint(low.fraction, high.fraction);
  const next = incremented(low.integer);
  if (next !== undefined && next < upper) return next;
  return low.integer + midpoint(low.fraction, null);
}

/** A longer computed rank makes the move rewrite every rank with `evenRanks`. */
export const MAX_RANK_LENGTH = 64;

/** `count` ranks in order, as appending them one by one gives. */
export function evenRanks(count: number): string[] {
  const ranks: string[] = [];
  for (let n = 0; n < count; n++) ranks.push(rankAfter(ranks.at(-1) ?? null));
  return ranks;
}

/** Where a ticket moves to: before or after another ticket, or to the top or the bottom. */
export type TicketPlace =
  | "top"
  | "bottom"
  | { readonly before: number }
  | { readonly after: number };

/** The ticket `place` names, refusing the moved ticket itself. */
export function placeAnchor(id: number, place: TicketPlace): number | undefined {
  if (place === "top" || place === "bottom") return undefined;
  const anchor = "before" in place ? place.before : place.after;
  if (anchor === id) {
    throw new HacopaError("validation", `ticket ${id} cannot be placed next to itself`, {
      rule: "same-ticket",
      id,
    });
  }
  return anchor;
}

export function unknownTicket(id: number): HacopaError {
  return new HacopaError("validation", `ticket ${id} does not exist`, {
    rule: "unknown-ticket",
    id,
  });
}
