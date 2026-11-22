import type { EditBufferRenderable } from "@opentui/core";
import type { TestRendererSetup } from "@opentui/core/testing";
import { useTextField } from "../../../src/tui/editing/field.tsx";
import type { EditingFamily, FieldKind } from "../../../src/tui/editing/keys.ts";
import { type Harness, type HarnessOptions, mountApp } from "../commands/harness.tsx";
import type { Mounted } from "../render.ts";
import { step } from "../render.ts";

export const INPUT_TEXT = "one two three";
export const TEXTAREA_TEXT = "one two\nthree four";

export function InputField(props: { value?: string; onSubmit?: () => void }) {
  const field = useTextField("input");
  return (
    <input
      ref={field.ref}
      keyBindings={field.keyBindings}
      focused
      value={props.value ?? INPUT_TEXT}
      {...(props.onSubmit === undefined ? {} : { onSubmit: props.onSubmit })}
    />
  );
}

export function TextareaField(props: { value?: string }) {
  const field = useTextField("textarea");
  return (
    <textarea
      ref={field.ref}
      keyBindings={field.keyBindings}
      focused
      initialValue={props.value ?? TEXTAREA_TEXT}
      width={30}
      height={3}
    />
  );
}

export function fieldOf(kind: FieldKind) {
  return kind === "input" ? <InputField /> : <TextareaField />;
}

type Mount = Parameters<typeof mountApp>[0];

/** The app with one focused field, on the family's platform, with Kitty keys so `super` arrives. */
export async function mountField(
  mount: Mount,
  family: EditingFamily,
  kind: FieldKind,
  options: HarnessOptions = {},
): Promise<Harness & { editor(): EditBufferRenderable }> {
  const harness = await mountApp(mount, {
    host: { platform: family === "mac" ? "macos" : "linux", super: "supported" },
    renderer: { kittyKeyboard: true },
    editingKeys: family,
    children: fieldOf(kind),
    ...options,
  });
  const editor = () => {
    const focused = harness.setup.renderer.currentFocusedEditor;
    if (focused === null) throw new Error("no field has focus");
    return focused;
  };
  return { ...harness, editor };
}

/** Lets the clipboard's promises settle, then draws a frame. */
export function settle(setup: Mounted | TestRendererSetup) {
  return step(setup, () => Bun.sleep(0));
}
