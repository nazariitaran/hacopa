import type { InputKeyBinding } from "@opentui/core";
import type { EditingKeys } from "../../core/settings.ts";
import { userEditingKeys } from "../../service/user-settings.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type EditingFamily = "mac" | "pc";
export type FieldKind = "input" | "textarea";

export function editingFamily(setting: EditingKeys, platform: string): EditingFamily {
  if (setting !== "platform") return setting;
  return platform === "darwin" ? "mac" : "pc";
}

/** The user's family; the platform's when `settings.json` does not read, which the app state shows. */
export function userEditingFamily(env: Env, platform: string = process.platform): EditingFamily {
  try {
    return editingFamily(userEditingKeys(env), platform);
  } catch {
    return editingFamily("platform", platform);
  }
}

/** OpenTUI's own keys are the mac family; these replace or add to them for the pc one. */
const PC_KEYS: readonly InputKeyBinding[] = [
  { name: "a", ctrl: true, action: "select-all" },
  { name: "z", ctrl: true, action: "undo" },
  { name: "y", ctrl: true, action: "redo" },
  { name: "z", ctrl: true, shift: true, action: "redo" },
  { name: "home", action: "visual-line-home" },
  { name: "end", action: "visual-line-end" },
  { name: "home", shift: true, action: "select-visual-line-home" },
  { name: "end", shift: true, action: "select-visual-line-end" },
  { name: "home", ctrl: true, action: "buffer-home" },
  { name: "end", ctrl: true, action: "buffer-end" },
  { name: "home", ctrl: true, shift: true, action: "select-buffer-home" },
  { name: "end", ctrl: true, shift: true, action: "select-buffer-end" },
  { name: "left", ctrl: true, shift: true, action: "select-word-backward" },
  { name: "right", ctrl: true, shift: true, action: "select-word-forward" },
];

// A field's `keyBindings` replace the input's own list, which is only "enter submits".
const SUBMIT: InputKeyBinding = { name: "return", action: "submit" };

/** A field's `keyBindings`: merged over OpenTUI's defaults, so they hold only what differs. */
export function fieldKeyBindings(family: EditingFamily, kind: FieldKind): InputKeyBinding[] {
  const overrides = family === "pc" ? PC_KEYS : [];
  return kind === "input" ? [SUBMIT, ...overrides] : [...overrides];
}
