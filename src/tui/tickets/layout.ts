/** From this many columns the ticket and its form put the properties beside the description. */
export const WIDE_TICKET_COLUMNS = 100;
const WIDEST_RAIL_COLUMNS = 150;

/** The columns of the properties beside the description, on a screen `width` wide. */
export function railWidth(width: number): number {
  return width >= WIDEST_RAIL_COLUMNS ? 48 : 38;
}
