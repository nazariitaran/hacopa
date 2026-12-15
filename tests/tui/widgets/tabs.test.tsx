import { describe, expect, test } from "bun:test";
import { useEffect, useState } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { captureConsole } from "../../../src/tui/console.ts";
import { ErrorBoundary } from "../../../src/tui/error-boundary.tsx";
import { useColours } from "../../../src/tui/theme.tsx";
import { Tabs } from "../../../src/tui/widgets/tabs.tsx";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { cellColours, columnOf, inKit, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const TABS = [
  { key: "user", label: "User" },
  { key: "project", label: "Project" },
  { key: "keys", label: "Keys" },
];

interface Seen {
  selected: string[];
  focusRequests: number;
  mounts: string[];
}

/** A body with state of its own, which a remount starts afresh. */
function Body({ tab, seen }: { tab: string; seen: Seen }) {
  const [typed] = useState(() => `${tab} body ${seen.mounts.length + 1}`);
  useEffect(() => {
    seen.mounts.push(tab);
  }, [tab, seen]);
  const colours = useColours();
  // The same element uses the content prop in one body and children in the others; kept across a
  // switch, OpenTUI crashes when a <text> switches from content to children (see docs/opentui.md).
  return tab === "project" ? (
    <text fg={colours.text} content={typed} />
  ) : (
    <text fg={colours.text}>{typed}</text>
  );
}

function TabsUnderTest(props: { seen: Seen; focused?: boolean }) {
  const { seen } = props;
  const [selected, setSelected] = useState("user");
  return (
    <box flexDirection="column" height={4}>
      <Tabs
        tabs={TABS}
        selected={selected}
        onSelect={(key) => {
          seen.selected.push(key);
          setSelected(key);
        }}
        focused={props.focused ?? true}
        onFocusRequest={() => {
          seen.focusRequests++;
        }}
        body={(key) => <Body tab={key} seen={seen} />}
      />
    </box>
  );
}

function newSeen(): Seen {
  return { selected: [], focusRequests: 0, mounts: [] };
}

async function mountTabs(focused = true) {
  const seen = newSeen();
  const setup = await mount(inKit(<TabsUnderTest seen={seen} focused={focused} />));
  await step(setup);
  return { setup, seen };
}

describe("tabs", () => {
  test("draw the tabs over the body of the one on show", async () => {
    const { setup } = await mountTabs();
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "User")).toBe(" User  Project  Keys");
    expect(lineWith(frame, "body")).toBe("user body 1");
  });

  test("the tab on show stands on the selection colour with focus, and on the surface without", async () => {
    for (const [focused, background] of [
      [true, DARK.colours.selection],
      [false, DARK.colours.surface],
    ] as const) {
      const { setup } = await mountTabs(focused);
      const frame = setup.captureCharFrame();
      const row = rowOf(frame, "User");
      const line = lineWith(frame, "User");
      const cells = cellColours(setup.captureSpans(), row);
      expect(cells[columnOf(line, "User")]?.bg).toBe(background);
      expect(cells[columnOf(line, "Project")]?.bg).not.toBe(background);
    }
  });

  test("right and left move between the tabs and stop at the ends", async () => {
    const { setup, seen } = await mountTabs();
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    const frame = await step(setup, () => setup.mockInput.pressArrow("left"));
    expect(seen.selected).toEqual(["project", "keys", "project"]);
    expect(lineWith(frame, "body")).toBe("project body 4");
  });

  test("a key at an end goes on to the next binding", async () => {
    const ran: string[] = [];
    const commands: CommandSpec[] = [
      ...APP_COMMANDS,
      {
        id: "test.left",
        title: "Left",
        layer: "global",
        keys: ["left"],
        run: () => ran.push("left"),
      },
    ];
    const seen = newSeen();
    const { setup } = await mountApp(mount, {
      commands,
      children: <TabsUnderTest seen={seen} />,
    });
    await step(setup);
    await step(setup, () => setup.mockInput.pressArrow("left"));
    expect(ran).toEqual(["left"]);
    expect(seen.selected).toEqual([]);
  });

  test("a click on a tab shows it and asks for focus", async () => {
    const { setup, seen } = await mountTabs(false);
    const frame = setup.captureCharFrame();
    const line = lineWith(frame, "Keys");
    await step(setup, () => setup.mockMouse.click(columnOf(line, "Keys"), rowOf(frame, "Keys")));
    expect(seen.selected).toEqual(["keys"]);
    expect(seen.focusRequests).toBe(1);
  });

  test("without focus, the arrows do nothing", async () => {
    const { setup, seen } = await mountTabs(false);
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(seen.selected).toEqual([]);
  });

  test("a switch remounts the body, and no element changes between content and children", async () => {
    const restore = captureConsole(createLogger({ folder: freshHome(), front: "tui" }));
    const errors: unknown[] = [];
    const seen = newSeen();
    let frames: string[] = [];
    try {
      const setup = await mount(
        inKit(
          <ErrorBoundary onError={(error) => errors.push(error)}>
            <TabsUnderTest seen={seen} />
          </ErrorBoundary>,
        ),
      );
      await step(setup);
      frames = [
        await step(setup, () => setup.mockInput.pressArrow("right")),
        await step(setup, () => setup.mockInput.pressArrow("right")),
        await step(setup, () => setup.mockInput.pressArrow("left")),
        await step(setup, () => setup.mockInput.pressArrow("left")),
      ];
    } finally {
      restore();
    }
    expect(errors).toEqual([]);
    expect(frames.map((frame) => lineWith(frame, "body"))).toEqual([
      "project body 2",
      "keys body 3",
      "project body 4",
      "user body 5",
    ]);
    expect(seen.mounts).toEqual(["user", "project", "keys", "project", "user"]);
  });
});
