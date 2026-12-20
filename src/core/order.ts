import { HacopaError } from "./errors.ts";

export type OrderPlace = "before" | "after";

export function reorderedIds(
  items: readonly { readonly id: number }[],
  moving: number,
  place: OrderPlace,
  anchor: number,
): number[] {
  if (!items.some((item) => item.id === moving)) throw notInList(moving);
  const ids = items.map((item) => item.id).filter((id) => id !== moving);
  const at = ids.indexOf(anchor);
  if (at < 0) throw notInList(anchor);
  ids.splice(place === "before" ? at : at + 1, 0, moving);
  return ids;
}

function notInList(id: number): HacopaError {
  return new HacopaError("unexpected", `item ${id} is not in the list to reorder`, { id });
}
