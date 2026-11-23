import { expect, test } from "bun:test";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

interface Float {
  /** On the field that holds the list. */
  readonly fieldZ?: number;
  /** On the list itself. */
  readonly listZ?: number;
  readonly background?: boolean;
  readonly open?: boolean;
  readonly clicks?: string[];
}

/**
 * Three one-line fields in a column; the first holds a list placed with `position="absolute"` one
 * row below it, three rows tall, so it covers where the second and third fields are drawn.
 */
function Fields(props: Float) {
  const { fieldZ, listZ, background = false, open = true, clicks = [] } = props;
  return (
    <box flexDirection="column" width={20} height={8}>
      <box height={1} flexShrink={0} position="relative" {...(fieldZ ? { zIndex: fieldZ } : {})}>
        <text content="first field" />
        {open ? (
          <box
            position="absolute"
            top={1}
            left={2}
            width={10}
            height={3}
            flexDirection="column"
            {...(background ? { backgroundColor: "#202020" } : {})}
            {...(listZ ? { zIndex: listZ } : {})}
          >
            {["option a", "option b", "option c"].map((option) => (
              <text
                key={option}
                content={option}
                onMouseDown={() => clicks.push(`list ${option}`)}
              />
            ))}
          </box>
        ) : null}
      </box>
      {["second", "third"].map((name) => (
        <box key={name} height={1} flexShrink={0} onMouseDown={() => clicks.push(name)}>
          <text content={`${name} field`} />
        </box>
      ))}
      <text content="last line" />
    </box>
  );
}

async function rowsOf(props: Float, mouse = false): Promise<string[]> {
  const setup = await mount(<Fields {...props} />, { useMouse: mouse });
  return setup
    .captureCharFrame()
    .split("\n")
    .slice(0, 4)
    .map((row) => row.trimEnd());
}

test("an absolute box leaves the column's layout as it was", async () => {
  expect(await rowsOf({ open: false })).toEqual([
    "first field",
    "second field",
    "third field",
    "last line",
  ]);
  const open = await rowsOf({ fieldZ: 1, background: true });
  expect(open[0]).toBe("first field");
  expect(open[3]).toBe("laoption c");
});

test("a zIndex on the absolute box alone leaves it under the later siblings of its parent", async () => {
  expect(await rowsOf({ listZ: 10, background: true })).toEqual([
    "first field",
    "secondofield",
    "thirdifield",
    "lasttlinec",
  ]);
});

test("a zIndex on the parent puts the box over them, but blank cells show what is below", async () => {
  expect(await rowsOf({ fieldZ: 1 })).toEqual([
    "first field",
    "seoptioniald",
    "thoptionebd",
    "laoptionec",
  ]);
});

test("a zIndex on the parent and a background cover them, and a click reaches the box on top", async () => {
  const clicks: string[] = [];
  const setup = await mount(<Fields fieldZ={1} background clicks={clicks} />, { useMouse: true });
  expect(
    setup
      .captureCharFrame()
      .split("\n")
      .slice(1, 3)
      .map((row) => row.trimEnd()),
  ).toEqual(["seoption a", "thoption b"]);
  await step(setup, () => setup.mockMouse.click(4, 2));
  await step(setup, () => setup.mockMouse.click(15, 2));
  expect(clicks).toEqual(["list option b", "third"]);
});
