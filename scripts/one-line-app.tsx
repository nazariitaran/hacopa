// The start-up baseline for scripts/bench-tui-start.ts: one line of OpenTUI text; ctrl+c quits.
import { createCliRenderer } from "@opentui/core";
import { createRoot, useKeyboard } from "@opentui/react";

function App() {
  useKeyboard((key) => {
    if (key.ctrl && key.name === "c") renderer.destroy();
  });
  return <text content="hello from one-line" />;
}

const renderer = await createCliRenderer({ useMouse: true, exitOnCtrlC: false });
createRoot(renderer).render(<App />);
