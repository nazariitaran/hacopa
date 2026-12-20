import type { Side } from "./router.ts";

/**
 * Cardinality at one end of an ER relationship: how many of the entity at that end take part, in
 * words for a focused relationship and in crow's-foot glyphs where the line meets the box. Its own
 * module, as the parser needs the words and the scene the glyphs.
 */

export type Cardinality = "zero-or-one" | "one" | "zero-or-more" | "one-or-more";

export const CARDINALITY_WORDS: { readonly [K in Cardinality]: string } = {
  "zero-or-one": "zero or one",
  one: "exactly one",
  "zero-or-more": "zero or more",
  "one-or-more": "one or more",
};

const ZERO = "○";
/** A double bar, so a mark never reads as two lines crossing. */
const BAR_ACROSS_VERTICAL = "╪";
const BAR_ACROSS_HORIZONTAL = "╫";
/** A crow's foot whose toes touch the box on that side of it. */
const CROWS_FOOT: { readonly [K in Side]: string } = {
  top: "∧",
  bottom: "∨",
  left: "<",
  right: ">",
};

/**
 * The glyphs on the two cells next to a box, from the box outwards: the maximum (one, or a crow's
 * foot), then the minimum (zero, or one), for the side of the box the line meets.
 */
export function cardinalityGlyphs(cardinality: Cardinality, side: Side): readonly [string, string] {
  const bar = side === "top" || side === "bottom" ? BAR_ACROSS_VERTICAL : BAR_ACROSS_HORIZONTAL;
  const many = cardinality === "zero-or-more" || cardinality === "one-or-more";
  const optional = cardinality === "zero-or-one" || cardinality === "zero-or-more";
  return [many ? CROWS_FOOT[side] : bar, optional ? ZERO : bar];
}
