#!/usr/bin/env bun
// Usage: bun spikes/opentui-0.9.2/click-cursor.tsx [--no-mouse]
// A textarea with known text. Click in it: the cursor's row and column are shown live, with the cell
// that was clicked. ctrl+q quits.
import { createCliRenderer, type TextareaRenderable } from "@opentui/core";
import { createRoot, useKeyboard, useRenderer } from "@opentui/react";
import { useRef, useState } from "react";

delete process.env.DEV;

const useMouse = !process.argv.includes("--no-mouse");
const renderer = await createCliRenderer({ exitOnCtrlC: false, useMouse });

const TEXT = [
  "0123456789 first line",
  "second line, a little longer than the first",
  "日本語 wide characters, then text",
  "cafe\u0301 with a combining accent",
].join("\n");

function App() {
  const r = useRenderer();
  const ref = useRef<TextareaRenderable>(null);
  const [cursor, setCursor] = useState("row 0, col 0");
  const [click, setClick] = useState("none");

  const update = () => {
    const c = ref.current?.logicalCursor;
    if (c) setCursor(`row ${c.row}, col ${c.col}`);
  };

  useKeyboard((key) => {
    if (key.ctrl && key.name === "q") r.destroy();
  });

  return (
    <box flexDirection="column" padding={1} gap={1}>
      <text
        content={`Click cursor check (useMouse ${useMouse ? "on" : "off"}). Click in the box; ctrl+q quits.`}
      />
      <box border title="textarea" height={6}>
        <textarea
          ref={ref}
          focused
          initialValue={TEXT}
          onCursorChange={update}
          onMouseDown={(event) => {
            const box = ref.current;
            if (box) setClick(`cell x ${event.x - box.x}, y ${event.y - box.y} inside the field`);
            setTimeout(update, 0);
          }}
        />
      </box>
      <text content={`cursor: ${cursor}`} />
      <text content={`last click: ${click}`} />
    </box>
  );
}

renderer.on("destroy", () => process.exit(0));
createRoot(renderer).render(<App />);
