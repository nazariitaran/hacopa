import { describe, expect, test } from "bun:test";
import { act } from "react";
import { useScreenSize } from "../../../src/tui/widgets/screen-size.ts";
import { mountPerTest } from "../render.ts";

const mount = mountPerTest();

function Size({ name }: { name: string }) {
  const { width, height } = useScreenSize();
  return <text content={`${name} ${width}x${height}`} />;
}

describe("useScreenSize", () => {
  test("twenty readers share one resize listener and all follow a resize", async () => {
    const names = Array.from({ length: 20 }, (_, index) => `s${index}`);
    const setup = await mount(
      <box flexDirection="column">
        {names.map((name) => (
          <Size key={name} name={name} />
        ))}
      </box>,
      { width: 30, height: 25 },
    );
    expect(setup.renderer.listenerCount("resize")).toBeLessThanOrEqual(2);
    expect(setup.captureCharFrame()).toContain("s19 30x25");

    await act(async () => setup.resize(36, 25));
    await setup.renderOnce();
    const frame = setup.captureCharFrame();
    expect(frame).toContain("s0 36x25");
    expect(frame).toContain("s19 36x25");
  });
});
