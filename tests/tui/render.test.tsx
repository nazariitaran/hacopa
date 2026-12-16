import { expect, spyOn, test } from "bun:test";
import { type Mounted, mountPerTest, step } from "./render.ts";

const mount = mountPerTest();

// A test that times out keeps running while the next ones do. Each pair below runs in order: the
// first test leaves work of its own running, and the second sees what becomes of it.
const ENDED = "the test that mounted this renderer has ended";
let stepping: { setup: Mounted; rest: Promise<unknown> } | undefined;
let mounting: Promise<string> | undefined;

test("a test ends while a step of its own is still running", async () => {
  const setup = await mount(<text content="first" />);
  // The step's action is still running when the test ends; its frame is due after.
  const rest = step(setup, () => Bun.sleep(40));
  rest.catch(() => {});
  stepping = { setup, rest };
});

test("its renderer takes no more steps, and the next test's mount renders", async () => {
  if (stepping === undefined) throw new Error("the test before this one did not run");
  const setup = await mount(<text content="second" />);
  expect(setup.captureCharFrame()).toContain("second");

  await expect(stepping.rest).rejects.toThrow(ENDED);
  await expect(step(stepping.setup)).rejects.toThrow(ENDED);
  await expect(stepping.setup.renderOnce()).rejects.toThrow(ENDED);
  expect(await step(setup)).toContain("second");
});

test("a test ends before it mounts and steps", () => {
  mounting = Bun.sleep(5).then(async () => {
    const late = await mount(<text content="late" />);
    return step(late, () => Bun.sleep(40));
  });
});

test("its acts and the next test's take turns", async () => {
  if (mounting === undefined) throw new Error("the test before this one did not run");
  const errors = spyOn(console, "error");
  try {
    const setup = await mount(<text content="fourth" />);
    const [mine, late] = await Promise.all([step(setup, () => Bun.sleep(40)), mounting]);
    expect(mine).toContain("fourth");
    expect(late).toContain("late");
    const again = await mount(<text content="again" />);
    expect(again.captureCharFrame()).toContain("again");
    expect(errors.mock.calls.flat().join("\n")).not.toContain("overlapping act()");
  } finally {
    errors.mockRestore();
  }
});
