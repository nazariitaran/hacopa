import { useKeyboard as useKeys } from "@opentui/react";

export function RootFrame() {
  useKeys(() => {});
  return <box title="hacopa" />;
}
