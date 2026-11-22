import { CliRenderEvents, type CliRenderer, type Selection } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer, useSelectionHandler } from "@opentui/react";
import { useMemo } from "react";
import { useCommandContext, useCommandLayer } from "../commands/layers.tsx";
import { copyText } from "./clipboard-keys.ts";

/**
 * OpenTUI reports a selection when the mouse is released but not when it is cleared (by a click, or
 * `clearSelection()`), so each frame checks whether the answer changed.
 */
function hasSelection(renderer: CliRenderer): ReactiveMatcher {
  const get = () => (renderer.getSelection()?.getSelectedText() ?? "") !== "";
  return {
    get,
    subscribe(onChange) {
      let last = get();
      const check = () => {
        const now = get();
        if (now === last) return;
        last = now;
        onChange();
      };
      renderer.on(CliRenderEvents.SELECTION, check);
      renderer.on(CliRenderEvents.FRAME, check);
      return () => {
        renderer.off(CliRenderEvents.SELECTION, check);
        renderer.off(CliRenderEvents.FRAME, check);
      };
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
