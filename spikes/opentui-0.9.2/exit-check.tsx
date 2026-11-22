// An app that ends in one of several ways, to see what it leaves the terminal in.
// Usage: bun exit-check.tsx [quit|component|timer|promise|wait] [guard]
// In every mode q calls renderer.destroy(). It listens on the renderer, so it still works after a
// render error has replaced the React tree.
//   quit       only q
//   component  e throws in a component's render
//   timer      e throws in a setTimeout callback
//   promise    e rejects a promise that nothing handles
//   wait       nothing ends it but a signal
//   guard      the app handles errors itself: an error boundary and process handlers destroy the
//              renderer, print one line to stderr and exit 1; the console overlay stays closed
import { createCliRenderer } from "@opentui/core";
import { createRoot, useKeyboard } from "@opentui/react";
import { Component, type ReactNode, useState } from "react";

const mode = process.argv[2] ?? "quit";
const guard = process.argv[3] === "guard";

function Boom(): never {
  throw new Error("thrown in a component");
}

let failing = false;
async function fail(error: unknown): Promise<void> {
  if (failing) return;
  failing = true;
  renderer.destroy();
  await renderer.closed;
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`exit-check: crashed (${message})\n`);
  process.exit(1);
}

class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    void fail(error);
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function App() {
  const [broken, setBroken] = useState(false);
  useKeyboard((key) => {
    if (key.name !== "e") return;
    if (mode === "component") setBroken(true);
    if (mode === "timer") {
      setTimeout(() => {
        throw new Error("thrown in a timer");
      }, 0);
    }
    if (mode === "promise") void Promise.reject(new Error("rejected promise"));
  });
  const hint = mode === "quit" ? "q quits" : mode === "wait" ? "q quits, or send a signal" : "e fails, q quits";
  return (
    <box border title="exit-check">
      <text content={`mode ${mode}${guard ? " guard" : ""}: ${hint}. Drag over this line with the mouse.`} />
      {broken ? <Boom /> : null}
    </box>
  );
}

const renderer = await createCliRenderer({
  useMouse: true,
  exitOnCtrlC: false,
  ...(guard ? { openConsoleOnError: false } : {}),
});
renderer.keyInput.on("keypress", (key) => {
  if (key.name === "q") renderer.destroy();
});
if (guard) {
  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
}
createRoot(renderer).render(
  guard ? (
    <Guard>
      <App />
    </Guard>
  ) : (
    <App />
  ),
);
