import type { OrderPlace } from "../core/order.ts";
import { usageError } from "./args.ts";
import type { CallLine } from "./registry.ts";

const PLACE_FLAGS = ["--before", "--after"];

export function placeFlags(line: CallLine): [OrderPlace, string] {
  const before = line.string("before");
  const after = line.string("after");
  if ((before === undefined) === (after === undefined)) {
    throw usageError(`give exactly one of ${PLACE_FLAGS.join(", ")}`, line.commandPath, {
      flags: PLACE_FLAGS,
    });
  }
  return before === undefined ? ["after", after ?? ""] : ["before", before];
}
