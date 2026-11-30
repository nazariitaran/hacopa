import { describe, expect, test } from "bun:test";
import { DARK } from "../../../src/core/themes/dark.ts";
import { rendererColours } from "../../../src/tui/theme.tsx";
import { ScrollText } from "../../../src/tui/widgets/scroll-text.tsx";
import { DARK_LOOK, mountPerTest, step, wheelBurst } from "../render.ts";
import { inKit, lines, strayColours } from "./helpers.tsx";

const mount = mountPerTest();

const PAGE_DOWN = "\x1b[6~";
const TEXT = Array.from({ length: 50 }, (_, i) => `row ${String(i + 1).padStart(2, "0")}`).join(
  "\n",
);

async function mountText(props: { focused?: boolean; title?: string } = {}) {
  const seen = { focusRequests: 0 };
  const setup = await mount(
    inKit(
      <box height={10} flexDirection="column">
        <ScrollText
          text={TEXT}
          focused={props.focused ?? true}
          onFocusRequest={() => {
            seen.focusRequests++;
          }}
          {...(props.title === undefined ? {} : { title: props.title })}
        />
      </box>,
    ),
    { height: 12, ...rendererColours(DARK_LOOK) },
  );
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const press = (key: string) => step(setup, () => setup.mockInput.pressKey(key));
  return { setup, seen, press };
}

/** The number of the first row on show. */
function top(frame: string): number {
  const match = frame.match(/row (\d{2})/);
  return match === null ? -1 : Number(match[1]);
}

describe("scroll text", () => {
  test("the row keys scroll it while it has focus", async () => {
    const { setup, press } = await mountText();
    expect(top(setup.captureCharFrame())).toBe(1);
    expect(top(await step(setup, () => setup.mockInput.pressArrow("down")))).toBe(2);
    expect(top(await press(PAGE_DOWN))).toBe(12);
    const end = await press("END");
    expect(end).toContain("row 50");
    expect(lines(end)[9]).toContain("row 50");
    expect(top(await press("HOME"))).toBe(1);
  });

  test("without focus it takes no keys, and a click asks for focus", async () => {
    const { setup, seen } = await mountText({ focused: false });
    expect(top(await step(setup, () => setup.mockInput.pressArrow("down")))).toBe(1);
    await step(setup, () => setup.mockMouse.click(3, 3));
    expect(seen.focusRequests).toBe(1);
  });

  test("the wheel scrolls it, focused or not", async () => {
    const { setup } = await mountText({ focused: false });
    let frame = setup.captureCharFrame();
    for (let i = 0; i < 3; i++)
      frame = await step(setup, () => setup.mockMouse.scroll(3, 3, "down"));
    expect(top(frame)).toBeGreaterThan(1);
  });

  test("wheel events that arrive in one write each scroll a row", async () => {
    const { setup } = await mountText({ focused: false });
    const before = top(setup.captureCharFrame());
    expect(top(await wheelBurst(setup, 3, 3, "down", 4))).toBe(before + 4);
  });

  test("with a title it has a border, and every colour is the theme's", async () => {
    const { setup } = await mountText({ title: "Notes" });
    const frame = setup.captureCharFrame();
    expect(lines(frame)[0]).toContain("Notes");
    expect(lines(frame)[1]).toContain("│row 01");
    expect(strayColours(setup.captureSpans(), DARK)).toEqual([]);
  });
});
