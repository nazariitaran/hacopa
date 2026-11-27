import type { KeyStrokeInput } from "@opentui/keymap";
import { TERMINAL_KEEPS } from "./footer.tsx";
import { formatKey } from "./key-format.ts";
import { type AppKeymap, modModifier } from "./keymap.ts";
import { useCommandContext, useCommandRegistry } from "./layers.tsx";

function strokeOf(keymap: AppKeymap, key: string): KeyStrokeInput | undefined {
  const resolved = key.replace(/(^|\+)mod(?=\+)/gi, `$1${modModifier(keymap)}`);
  return keymap.parseKeySequence(resolved)[0]?.stroke;
}

/**
 * Key strings as `keyBindings` holds them, shown as the footer and help show keys: `enter`, `⇧tab`,
 * `ctrl+r`. A `cmd+` key the terminal does not pass on is left out, as the footer leaves it, unless
 * it is the only one; a key shown twice shows once.
 */
export function formatKeys(keymap: AppKeymap, keys: readonly string[]): string[] {
  const { platform, modifiers } = keymap.getHostMetadata();
  const superReported = modifiers.super === "supported";
  const strokes = keys.flatMap((key) => {
    const stroke = strokeOf(keymap, key);
    return stroke === undefined ? [] : [stroke];
  });
  const passed = strokes.filter(
    (stroke) => !stroke.super || (superReported && !TERMINAL_KEEPS.has(stroke.name)),
  );
  const shown = passed.length > 0 ? passed : strokes.slice(0, 1);
  return [...new Set(shown.map((stroke) => formatKey(stroke, platform)))];
}

/** The first key of a command as the footer shows it, such as `⇧n`, for a screen's own hint. */
export function useKeyHint(id: string): string | undefined {
  const registry = useCommandRegistry();
  const { keymap } = useCommandContext();
  const [key] = registry.keysOf(id);
  if (key === undefined) return undefined;
  const stroke = strokeOf(keymap, key);
  return stroke === undefined ? undefined : formatKey(stroke, keymap.getHostMetadata().platform);
}
