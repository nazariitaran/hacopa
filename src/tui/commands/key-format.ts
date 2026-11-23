import type { HostPlatform, KeyStrokeInput } from "@opentui/keymap";

/** How a key is shown in the footer, help and the palette; a key not named here shows its name. */
export const KEY_NAMES: Readonly<Record<string, string>> = {
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  return: "enter",
  enter: "enter",
  escape: "esc",
  delete: "del",
  backspace: "⌫",
  pageup: "pgup",
  pagedown: "pgdn",
};

/** The arrows in the order a group of them shows. */
const ARROWS = ["up", "down", "left", "right"];

/** The modifiers before the key's name: `ctrl+`, `alt+`, `cmd+` (`super+` off macOS), then `⇧`. */
function modifiers(stroke: KeyStrokeInput, platform: HostPlatform): string {
  let shown = "";
  if (stroke.ctrl) shown += "ctrl+";
  if (stroke.meta) shown += "alt+";
  if (stroke.super) shown += platform === "macos" ? "cmd+" : "super+";
  if (stroke.hyper) shown += "hyper+";
  if (stroke.shift) shown += "⇧";
  return shown;
}

function nameOf(stroke: KeyStrokeInput): string {
  return KEY_NAMES[stroke.name] ?? stroke.name;
}

/** One key as hacopa shows it: `↑`, `enter`, `⇧tab`, `ctrl+r`. */
export function formatKey(stroke: KeyStrokeInput, platform: HostPlatform = "unknown"): string {
  return modifiers(stroke, platform) + nameOf(stroke);
}

/**
 * Several keys as one hint. Keys with the same modifiers and names one cell wide run together after
 * the modifiers, arrows in the order up, down, left, right: `↑↓←→`, `⇧↑↓`. Others are separated by
 * `/`.
 */
export function formatKeyGroup(
  strokes: readonly KeyStrokeInput[],
  platform: HostPlatform = "unknown",
): string {
  const [first] = strokes;
  if (first === undefined) return "";
  const shared = modifiers(first, platform);
  const together = strokes.every(
    (stroke) => modifiers(stroke, platform) === shared && Bun.stringWidth(nameOf(stroke)) === 1,
  );
  if (!together) return strokes.map((stroke) => formatKey(stroke, platform)).join("/");
  const arrowRank = (stroke: KeyStrokeInput) => {
    const rank = ARROWS.indexOf(stroke.name);
    return rank === -1 ? ARROWS.length : rank;
  };
  const ordered = [...strokes].sort((a, b) => arrowRank(a) - arrowRank(b));
  return shared + ordered.map(nameOf).join("");
}
