import type { InputKeyBinding, InputRenderable, TextareaRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { createContext, type ReactNode, type RefObject, useContext, useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { type EditingFamily, editingFamily, type FieldKind, fieldKeyBindings } from "./keys.ts";

const FamilyContext = createContext<EditingFamily | null>(null);

/** Gives the text fields the user's editing key family. */
export function EditingKeysProvider(props: { family: EditingFamily; children?: ReactNode }) {
  return <FamilyContext.Provider value={props.family}>{props.children}</FamilyContext.Provider>;
}

/** The family from `EditingKeysProvider`, else the platform's. */
export function useEditingFamily(): EditingFamily {
  return useContext(FamilyContext) ?? editingFamily("platform", process.platform);
}

export interface TextField<T> {
  /** Goes on the element: the field's copy, cut and paste keys run while it has focus. */
  readonly ref: RefObject<T | null>;
  readonly keyBindings: InputKeyBinding[];
}

/**
 * The editing keys and the clipboard keys of one `<input>` or `<textarea>`; `active` turns the
 * clipboard keys off while the field's screen is not on top.
 */
export function useTextField(kind: "input", active?: ReactiveMatcher): TextField<InputRenderable>;
export function useTextField(
  kind: "textarea",
  active?: ReactiveMatcher,
): TextField<TextareaRenderable>;
export function useTextField(
  kind: FieldKind,
  active?: ReactiveMatcher,
): TextField<TextareaRenderable> {
  const family = useEditingFamily();
  const ref = useRef<TextareaRenderable | null>(null);
  useCommandLayer("field:text", { target: ref, ...(active === undefined ? {} : { active }) });
  const keyBindings = useMemo(() => fieldKeyBindings(family, kind), [family, kind]);
  return { ref, keyBindings };
}
