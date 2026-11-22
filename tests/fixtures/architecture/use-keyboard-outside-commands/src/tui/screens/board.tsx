import { useKeyboard } from "@opentui/react";

export function Board() {
  useKeyboard((key) => {
    if (key.name === "q") process.exit(0);
  });
  return <text content="board" />;
}
