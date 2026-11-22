import { useKeyboard } from "@opentui/react";

export function List() {
  useKeyboard(() => {});
  return <text content="list" />;
}
