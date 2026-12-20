import { userSettings } from "../service/user-settings.ts";
import type { Call } from "./registry.ts";

export function commentAuthor(call: Call): string | null {
  const explicit = call.string("author");
  if (explicit !== undefined) return explicit === "" ? null : explicit;
  return userSettings(call.env).name ?? null;
}

export function commentBlocksText(
  comments: readonly {
    readonly id: number;
    readonly author: string | null;
    readonly body: string;
    readonly created: string;
  }[],
): string {
  return comments
    .map((c) => `#${c.id}  ${c.author ?? "Anonymous"}  ${c.created}\n${c.body}`)
    .join("\n\n");
}
