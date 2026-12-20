import type { StatusRecord } from "../../core/entities/status.ts";
import {
  addStatus,
  listStatuses,
  moveStatus,
  removeStatus,
  renameStatus,
  setStartingStatus,
} from "../../service/statuses.ts";
import { columns, counted } from "../output.ts";
import { placeFlags } from "../place.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

function statusListText(statuses: readonly StatusRecord[]): string {
  return columns(
    statuses.map((s) => [
      s.name,
      s.category,
      ...(s.isFixed ? ["fixed"] : []),
      ...(s.isStarting ? ["starting"] : []),
    ]),
  );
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

export function checkStatusMove(line: CallLine): void {
  placeFlags(line);
}

export async function statusMove(call: Call): Promise<CommandOutput> {
  const [place, anchor] = placeFlags(call);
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
      : `${counted(moved.length, "ticket")} moved to ${removal.movedTo.name}: ${moved.join(", ")}`;
  return { value: removal, text: `removed status ${removal.removed.name}\n${where}` };
}

export async function statusDefault(call: Call): Promise<CommandOutput> {
  const status = await setStartingStatus(call.resolvedProject(), call.arg("name"));
  return { value: status, text: `new tickets start in ${status.name}` };
}
