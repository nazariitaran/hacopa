import { checkInboxStatusFilter, type InboxItem } from "../core/entities/inbox.ts";
import { listInboxItems } from "../service/inbox.ts";
import type { Call, CommandOutput } from "./registry.ts";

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
  const rows = items.map((item) => ({
    id: String(item.id),
    status: item.read === null ? "unread" : "read",
    author: item.author ?? "Anonymous",
    about: aboutText(item),
    message: firstLine(item.body),
    created: item.created,
  }));
  const width = (pick: (row: (typeof rows)[number]) => string) =>
    Math.max(...rows.map((row) => pick(row).length));
  const idW = width((row) => row.id);
  const statusW = width((row) => row.status);
  const authorW = width((row) => row.author);
  const aboutW = width((row) => row.about);
  const messageW = width((row) => row.message);
  return rows
    .map((row) =>
      [
        row.id.padStart(idW),
        row.status.padEnd(statusW),
        row.author.padEnd(authorW),
        row.about.padEnd(aboutW),
        row.message.padEnd(messageW),
        row.created,
      ].join("  "),
    )
    .join("\n");
}

export async function inboxList(call: Call): Promise<CommandOutput> {
  const status = checkInboxStatusFilter(call.string("status") ?? "unread");
  const items = await listInboxItems(call.resolvedProject(), status);
  return { value: items, text: inboxListText(items) };
}
