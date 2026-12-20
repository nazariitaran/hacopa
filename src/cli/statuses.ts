import type { StatusRecord } from "../core/entities/status.ts";
import type { OrderPlace } from "../core/order.ts";
import {
  addStatus,
  listStatuses,
  moveStatus,
  removeStatus,
  renameStatus,
  setStartingStatus,
} from "../service/statuses.ts";
import { usageError } from "./args.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

/** One line per status in order: name, category, then whether it is fixed or the starting one. */
export function statusListText(statuses: readonly StatusRecord[]): string {
  const nameWidth = Math.max(...statuses.map((s) => s.name.length));
  const categoryWidth = Math.max(...statuses.map((s) => s.category.length));
  return statuses
    .map((s) => {
      const notes = [s.isFixed ? "fixed" : undefined, s.isStarting ? "starting" : undefined];
      return [s.name.padEnd(nameWidth), s.category.padEnd(categoryWidth), ...notes]
        .filter((part) => part !== undefined)
        .join("  ")
        .trimEnd();
    })
    .join("\n");
}

function shownList(statuses: StatusRecord[]): CommandOutput {
  return { value: statuses, text: statusListText(statuses) };
}

export async function statusList(call: Call): Promise<CommandOutput> {
  return shownList(await listStatuses(call.resolvedProject()));
}

export async function statusAdd(call: Call): Promise<CommandOutput> {
  const status = await addStatus(
    call.resolvedProject(),
    call.arg("name"),
    call.string("category") ?? "",
  );
  return { value: status, text: `added status ${status.name} (${status.category})` };
}

export async function statusRename(call: Call): Promise<CommandOutput> {
  const status = await renameStatus(call.resolvedProject(), call.arg("name"), call.arg("new name"));
  return { value: status, text: `renamed the status to ${status.name} (${status.category})` };
}

const MOVE_FLAGS = ["--before", "--after"];

/** Exactly one of `--before <name>` and `--after <name>`. */
function statusPlace(line: CallLine): [OrderPlace, string] {
  const before = line.string("before");
  const after = line.string("after");
  if ((before === undefined) === (after === undefined)) {
    throw usageError(`give exactly one of ${MOVE_FLAGS.join(", ")}`, ["status", "move"], {
      flags: MOVE_FLAGS,
    });
  }
  return before === undefined ? ["after", after ?? ""] : ["before", before];
}

export function checkStatusMove(line: CallLine): void {
  statusPlace(line);
}

export async function statusMove(call: Call): Promise<CommandOutput> {
  const [place, anchor] = statusPlace(call);
  return shownList(await moveStatus(call.resolvedProject(), call.arg("name"), place, anchor));
}

export async function statusRemove(call: Call): Promise<CommandOutput> {
  const removal = await removeStatus(
    call.resolvedProject(),
    call.arg("name"),
    call.string("move-to"),
  );
  const moved = removal.movedTicketIds;
  const where =
    moved.length === 0
      ? "no ticket was moved"
      : `${moved.length} ${moved.length === 1 ? "ticket" : "tickets"} moved to ${removal.movedTo.name}: ${moved.join(", ")}`;
  return { value: removal, text: `removed status ${removal.removed.name}\n${where}` };
}

export async function statusDefault(call: Call): Promise<CommandOutput> {
  const status = await setStartingStatus(call.resolvedProject(), call.arg("name"));
  return { value: status, text: `new tickets start in ${status.name}` };
}
