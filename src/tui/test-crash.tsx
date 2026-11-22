import { useEffect, useState } from "react";

const MODES = ["component", "timer", "promise"] as const;
type Mode = (typeof MODES)[number];

/** `HACOPA_TEST_CRASH`, for tests only: the app fails in that way once it has started. */
export function testCrashMode(env: Readonly<Record<string, string | undefined>>): Mode | undefined {
  return MODES.find((mode) => mode === env.HACOPA_TEST_CRASH);
}

function Throws(): never {
  throw new Error("test crash in a component");
}

export function TestCrash({ mode }: { mode: Mode }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    // Late enough that the first frame is on the screen.
    const timer = setTimeout(() => {
      if (mode === "component") setBroken(true);
      if (mode === "timer") throw new Error("test crash in a timer");
      if (mode === "promise") void Promise.reject(new Error("test crash in a promise"));
    }, 100);
    return () => clearTimeout(timer);
  }, [mode]);
  return broken ? <Throws /> : null;
}
