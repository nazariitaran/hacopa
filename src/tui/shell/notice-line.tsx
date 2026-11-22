import { useNoticeClearedByKeys } from "../commands/notice-keys.ts";
import { useColours } from "../theme.tsx";
import { Line } from "../widgets/text.tsx";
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
      <Line fg={fg}>{state?.notice ?? ""}</Line>
    </box>
  );
}
