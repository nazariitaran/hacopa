import { useKeyboard } from "@opentui/react";

// A comment may name useKeyboard anywhere.
export function useKeys(): void {
  useKeyboard(() => {});
}
