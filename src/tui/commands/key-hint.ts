import { formatKey } from "./key-format.ts";
import { modModifier } from "./keymap.ts";
import { useCommandContext, useCommandRegistry } from "./layers.tsx";

/** The first key of a command as the footer shows it, such as `⇧n`, for a screen's own hint. */
export function useKeyHint(id: string): string | undefined {
  const registry = useCommandRegistry();
  const { keymap } = useCommandContext();
  const [key] = registry.keysOf(id);
  if (key === undefined) return undefined;
  const resolved = key.replace(/(^|\+)mod(?=\+)/gi, `$1${modModifier(keymap)}`);
  const [part] = keymap.parseKeySequence(resolved);
  return part === undefined ? undefined : formatKey(part.stroke, keymap.getHostMetadata().platform);
}
