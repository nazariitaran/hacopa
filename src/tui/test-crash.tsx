import { useKeyboard } from "@opentui/react";
import { useState } from "react";

const MODES = ["component", "timer", "promise"] as const;
type Mode = (typeof MODES)[number];

/** `HACOPA_TEST_CRASH`, for tests only: `x` makes the app fail in that way. */
export function testCrashMode(env: Readonly<Record<string, string | undefined>>): Mode | undefined {
  return MODES.find((mode) => mode === env.HACOPA_TEST_CRASH);
}

function Throws(): never {
  throw new Error("test crash in a component");
}

export function TestCrash({ mode }: { mode: Mode }) {
  const [broken, setBroken] = useState(false);
  useKeyboard((key) => {
    if (key.name !== "x") return;
    if (mode === "component") setBroken(true);
    if (mode === "timer") {
      setTimeout(() => {
        throw new Error("test crash in a timer");
      }, 0);
    }
    if (mode === "promise") void Promise.reject(new Error("test crash in a promise"));
  });
  return broken ? <Throws /> : null;
}
