import { type CliRenderer, PasteEvent } from "@opentui/core";
import type { CommandContext } from "../commands/registry.ts";

export const COPY_FAILED_NOTICE = "could not copy to the clipboard";
export const PASTE_REMOTE_NOTICE = "over a remote session, paste with the terminal's paste key";
export const PASTE_FAILED_NOTICE =
  "could not read the clipboard; paste with the terminal's paste key";

const encoder = new TextEncoder();

function notify(context: CommandContext, text: string): void {
  context.app()?.actions.showNotice(text);
}

/** Puts the text on the clipboard; a failure is the notice. */
export function copyText(context: CommandContext, text: string): void {
  void context.clipboard.copy(text).then((copied) => {
    if (!copied) notify(context, COPY_FAILED_NOTICE);
  });
}

/** The focused field's selection, else the screen's. */
function selectedText(renderer: CliRenderer): string {
  const editor = renderer.currentFocusedEditor;
  if (editor?.hasSelection()) return editor.getSelectedText();
  return renderer.getSelection()?.getSelectedText() ?? "";
}

/** Copies the selection; false when there is none, so the key goes on to the next binding. */
export function copySelection(context: CommandContext): boolean {
  const text = selectedText(context.renderer);
  if (text === "") return false;
  copyText(context, text);
  return true;
}

/** Copies the focused field's selection and deletes it; false when it has none. */
export function cutSelection(context: CommandContext): boolean {
  const editor = context.renderer.currentFocusedEditor;
  if (editor === null || !editor.hasSelection()) return false;
  const text = editor.getSelectedText();
  if (text === "") return false;
  copyText(context, text);
  editor.deleteSelection();
  return true;
}

/**
 * Pastes into the focused field through its own paste handling, so the text is cleaned as a
 * terminal paste is: an input drops the newlines. The read takes time, and the text goes nowhere if
 * the field lost focus meanwhile.
 */
export function pasteIntoField(context: CommandContext): boolean {
  const { renderer } = context;
  const editor = renderer.currentFocusedEditor;
  if (editor === null) return false;
  void context.clipboard.read().then((read) => {
    switch (read.status) {
      case "text":
        if (!editor.isDestroyed && renderer.currentFocusedEditor === editor) {
          editor.handlePaste?.(new PasteEvent(encoder.encode(read.text)));
        }
        return;
      case "remote":
        notify(context, PASTE_REMOTE_NOTICE);
        return;
      case "failed":
        notify(context, PASTE_FAILED_NOTICE);
        return;
      case "empty":
        return;
    }
  });
  return true;
}
