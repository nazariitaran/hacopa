import { CliRenderEvents, type CliRenderer, type Selection } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer, useSelectionHandler } from "@opentui/react";
import { useMemo } from "react";
import { useCommandContext, useCommandLayer } from "../commands/layers.tsx";
import { copyText } from "./clipboard-keys.ts";

function hasSelection(renderer: CliRenderer): ReactiveMatcher {
  return {
    get: () => (renderer.getSelection()?.getSelectedText() ?? "") !== "",
    subscribe(onChange) {
      renderer.on(CliRenderEvents.SELECTION, onChange);
      return () => renderer.off(CliRenderEvents.SELECTION, onChange);
    },
  };
}

/**
 * The mouse turns the terminal's own selection off, and OpenTUI copies nothing: a selection is
 * copied when the mouse is released, and its layer copies it again on `ctrl+c`.
 */
export function SelectionClipboard() {
  const renderer = useRenderer();
  const context = useCommandContext();
  const active = useMemo(() => hasSelection(renderer), [renderer]);
  useCommandLayer("page:selection", { active });
  useSelectionHandler((selection: Selection) => {
    const text = selection.getSelectedText();
    if (text !== "") copyText(context, text);
  });
  return null;
}
