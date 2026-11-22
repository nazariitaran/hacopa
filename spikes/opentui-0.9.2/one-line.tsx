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
    if (key.name === "x") renderer.requestRender();
    if (key.name === "f") renderer.resize(renderer.width, renderer.height);
    if (key.name === "s") void renderer.suspend().then(() => renderer.resume());
    if (key.name === "g") {
      const { width, height } = renderer;
      renderer.resize(width, height - 1);
      renderer.resize(width, height);
    }
  });
  return <text content="hello from one-line" />;
}

// ALT_FIRST=1: switch to the alternate screen before the renderer starts, so its start-up queries are
// written there and not on the main screen.
if (process.env.ALT_FIRST === "1") process.stdout.write("\x1b[?1049h");
const renderer = await createCliRenderer({ useMouse: true, exitOnCtrlC: false });
createRoot(renderer).render(<App />);
