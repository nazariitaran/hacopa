import { checkInboxStatusFilter, type InboxItem } from "../../core/entities/inbox.ts";
import { listInboxItems } from "../../service/inbox.ts";
import { columns } from "../output.ts";
import type { Call, CommandOutput } from "../registry.ts";

const MESSAGE_LIMIT = 60;

function aboutText(item: InboxItem): string {
  return item.about.kind === "page-thread"
    ? `${item.about.pageName} thread ${item.about.threadId}`
    : `ticket #${item.about.ticketId}`;
}

function firstLine(body: string): string {
  const line = (body.split("\n").find((each) => each.trim() !== "") ?? "").trim();
  return line.length <= MESSAGE_LIMIT ? line : `${line.slice(0, MESSAGE_LIMIT - 1)}…`;
}

function inboxListText(items: readonly InboxItem[]): string {
  if (items.length === 0) return "no inbox items";
  return columns(
    items.map((item) => [
      item.id,
      item.read === null ? "unread" : "read",
      item.author ?? "Anonymous",
      aboutText(item),
      firstLine(item.body),
      item.created,
    ]),
  );
}

export async function inboxList(call: Call): Promise<CommandOutput> {
  const status = checkInboxStatusFilter(call.string("status") ?? "unread");
  const items = await listInboxItems(call.resolvedProject(), status);
  return { value: items, text: inboxListText(items) };
}
