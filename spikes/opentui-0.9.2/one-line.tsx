// A one-line OpenTUI app, the start-up baseline.
// KEY_LOG=<file>: every key the app receives is appended to that file, with the time since start.
import { appendFileSync } from "node:fs";
import { createCliRenderer } from "@opentui/core";
import { createRoot, useKeyboard } from "@opentui/react";

const started = performance.now();
const keyLog = process.env.KEY_LOG;

function App() {
  useKeyboard((key) => {
    if (keyLog) appendFileSync(keyLog, `${key.name} ${Math.round(performance.now() - started)}\n`);
    if (key.ctrl && key.name === "c") renderer.destroy();
  });
  return <text content="hello from one-line" />;
}

const renderer = await createCliRenderer({ useMouse: true, exitOnCtrlC: false });
createRoot(renderer).render(<App />);
