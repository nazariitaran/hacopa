import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { useKeyboard } from "@opentui/react";
import { createLogger, type Logger } from "../../src/log/logger.ts";
import { captureConsole } from "../../src/tui/console.ts";
import { ErrorBoundary } from "../../src/tui/error-boundary.tsx";
import { RootFrame } from "../../src/tui/root-frame.tsx";
import { mountPerTest, step } from "./render.ts";

const mount = mountPerTest();

let restoreConsole = () => {};
afterEach(() => restoreConsole());

function testLog(): { log: Logger; lines: () => Record<string, unknown>[] } {
  const home = process.env.HACOPA_HOME;
  if (home === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  const log = createLogger({ folder: mkdtempSync(join(home, "tui-log-")), front: "tui" });
  const lines = () =>
    existsSync(log.file())
      ? readFileSync(log.file(), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
  return { log, lines };
}

function LogsOnL() {
  useKeyboard((key) => {
    if (key.name === "l") console.log("x");
  });
  return <RootFrame />;
}

function Throws(): never {
  throw new Error("thrown in render");
}

describe("the root frame", () => {
  test("is the first frame", async () => {
    const setup = await mount(<RootFrame />);
    const frame = setup.captureCharFrame();
    expect(frame).toContain("hacopa");
    expect(frame).toContain("press ctrl+c to quit");
  });
});

describe("console output", () => {
  test("console.log in a component writes one log line and leaves the frame unchanged", async () => {
    const { log, lines } = testLog();
    restoreConsole = captureConsole(log);
    const setup = await mount(<LogsOnL />);
    const before = setup.captureCharFrame();
    const after = await step(setup, () => setup.mockInput.pressKey("l"));
    expect(after).toBe(before);
    expect(lines()).toMatchObject([
      { level: "info", front: "tui", event: "console.output", text: "x" },
    ]);
    expect(lines()).toHaveLength(1);
  });

  test("an error passed to the console keeps its name and frames, not its message", () => {
    const { log, lines } = testLog();
    restoreConsole = captureConsole(log);
    console.error(new TypeError("ticket title"));
    const [line] = lines();
    expect(line).toMatchObject({ level: "error", event: "console.output" });
    expect(String(line?.text)).toStartWith("TypeError\n    at ");
    expect(String(line?.text)).not.toContain("ticket title");
  });

  test("the methods are put back", () => {
    const original = console.log;
    const { log } = testLog();
    captureConsole(log)();
    expect(console.log).toBe(original);
  });
});

describe("the error boundary", () => {
  test("hands a render error to onError and draws nothing", async () => {
    // React reports the caught error on the console as well.
    restoreConsole = captureConsole(testLog().log);
    const errors: unknown[] = [];
    const setup = await mount(
      <ErrorBoundary onError={(error) => errors.push(error)}>
        <Throws />
      </ErrorBoundary>,
    );
    const frame = await step(setup);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(Error);
    expect(frame.trim()).toBe("");
  });
});

describe("the test renderer", () => {
  test("keeps running after ctrl+c", async () => {
    const setup = await mount(<RootFrame />);
    await step(setup, () => setup.mockInput.pressCtrlC());
    expect(setup.renderer.isDestroyed).toBe(false);
  });

  test("has a clipboard that never reaches the system one", async () => {
    const setup = await mount(<RootFrame />);
    await setup.clipboard.writeText("copied", { destination: "best-available" });
    expect(setup.hostText()).toBe("copied");
    expect(setup.terminalWrites).toEqual([]);
  });
});
