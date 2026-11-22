import { sanitize } from "../../core/sanitize.ts";
import { useNoticeClearedByKeys } from "../commands/notice-keys.ts";
import { useColours } from "../theme.tsx";
import { useAppState, useAppStore } from "./app-slot.tsx";

/** One line: the notice, in the error colour for an error, until the next key. */
export function NoticeLine() {
  const colours = useColours();
  const app = useAppStore();
  const state = useAppState();
  useNoticeClearedByKeys(app);
  const fg = state?.noticeKind === "error" ? colours.error : colours.text;
  return (
    <box flexShrink={0} height={1} overflow="hidden">
      <text fg={fg} wrapMode="none" content={sanitize(state?.notice ?? "")} />
    </box>
  );
}
