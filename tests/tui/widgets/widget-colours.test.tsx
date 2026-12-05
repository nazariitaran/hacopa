import { describe, expect, test } from "bun:test";
import { type CapturedFrame, rgbToHex, TextAttributes } from "@opentui/core";
import type { ReactNode } from "react";
import { ICONS } from "../../../src/core/icons.ts";
import { THEMES } from "../../../src/core/themes/registry.ts";
import { COLOUR_TOKENS, type Theme, type ThemeColours } from "../../../src/core/themes/tokens.ts";
import { rendererColours } from "../../../src/tui/theme.tsx";
import { Button } from "../../../src/tui/widgets/button.tsx";
import { Checkbox } from "../../../src/tui/widgets/checkbox.tsx";
import { Dialog } from "../../../src/tui/widgets/dialog.tsx";
import { Form, type FormField } from "../../../src/tui/widgets/form.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import { Reader } from "../../../src/tui/widgets/markdown/reader.tsx";
import { PickerField } from "../../../src/tui/widgets/picker-field.tsx";
import { Select } from "../../../src/tui/widgets/select.tsx";
import { type Column, Table } from "../../../src/tui/widgets/table.tsx";
import { Tabs } from "../../../src/tui/widgets/tabs.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { Tree, type TreeNode } from "../../../src/tui/widgets/tree.tsx";
import { mountPerTest, step } from "../render.ts";
import { inKit, strayColours } from "./helpers.tsx";
import { projectState, ticketRecord } from "./markdown/helpers.ts";

const mount = mountPerTest();

/** A theme whose every token is a colour of its own, so a drawn colour names its token. */
const SYNTHETIC: Theme = {
  name: "synthetic",
  kind: "dark",
  colours: Object.fromEntries(
    COLOUR_TOKENS.map((token, index) => [
      token,
      `#${(index + 1).toString(16).padStart(2, "0")}8040`,
    ]),
  ) as unknown as ThemeColours,
};
const TOKEN_OF = new Map(COLOUR_TOKENS.map((token) => [SYNTHETIC.colours[token], token]));

const ATTRIBUTES = [
  ["bold", TextAttributes.BOLD],
  ["dim", TextAttributes.DIM],
  ["italic", TextAttributes.ITALIC],
  ["underline", TextAttributes.UNDERLINE],
  ["inverse", TextAttributes.INVERSE],
  ["strike", TextAttributes.STRIKETHROUGH],
] as const;

/**
 * The frame as a person reads it in review: each row that is not blank on the background, then its
 * runs of one style, as `fg on bg` tokens and attributes. A blank run has only a background and a
 * width.
 */
function describeFrame(frame: CapturedFrame): string {
  const name = (colour: string) => TOKEN_OF.get(colour) ?? colour;
  const out: string[] = [];
  for (const line of frame.lines) {
    const runs: { style: string; text: string }[] = [];
    for (const span of line.spans) {
      const bg = name(rgbToHex(span.bg));
      const attributes = ATTRIBUTES.filter(([, bit]) => (span.attributes & bit) !== 0);
      const style =
        span.text.trim() === ""
          ? `on ${bg}`
          : [`${name(rgbToHex(span.fg))} on ${bg}`, ...attributes.map(([word]) => word)].join(" ");
      const last = runs.at(-1);
      if (last?.style === style) last.text += span.text;
      else runs.push({ style, text: span.text });
    }
    const shown = runs.filter((run) => run.style !== "on background");
    if (shown.length === 0) continue;
    out.push(
      `  ${line.spans
        .map((span) => span.text)
        .join("")
        .trimEnd()}`,
    );
    for (const run of shown) {
      const text = run.style.startsWith("on ")
        ? `${Bun.stringWidth(run.text)} blank`
        : JSON.stringify(run.text.trimEnd());
      out.push(`    ${run.style}: ${text}`);
    }
  }
  return out.join("\n");
}

const nothing = () => {};

const TREE: readonly TreeNode[] = [
  { key: "a", depth: 0, icon: "■", iconColour: "iconFolder", label: "open" },
  { key: "b", depth: 1, icon: "≡", label: "leaf" },
  { key: "c", depth: 0, label: "shut" },
  { key: "d", depth: 1, label: "hidden" },
];

interface Row {
  readonly id: number;
  readonly state: "done" | "late";
}

const COLUMNS: readonly Column<Row>[] = [
  { id: "id", title: "Id", value: (row) => String(row.id), width: 5, align: "right" },
  {
    id: "state",
    title: "State",
    value: (row) => row.state,
    minWidth: 6,
    tone: (row) => (row.state === "late" ? "error" : undefined),
  },
];

const FIELDS: readonly FormField[] = [
  { kind: "text", key: "title", label: "Title" },
  { kind: "checkbox", key: "urgent", label: "Urgent" },
];

/** Each widget part by state, at the least size that shows it. */
const WIDGETS: readonly {
  readonly name: string;
  readonly size: { readonly width: number; readonly height: number };
  readonly node: (focused: boolean) => ReactNode;
  /** Pressed once drawn, focused only. */
  readonly press?: "enter";
}[] = [
  {
    name: "button",
    size: { width: 12, height: 1 },
    node: (focused) => <Button label="Go" onPress={nothing} focused={focused} />,
  },
  {
    name: "checkbox",
    size: { width: 12, height: 1 },
    node: (focused) => <Checkbox label="Tick" checked onChange={nothing} focused={focused} />,
  },
  {
    name: "tabs",
    size: { width: 16, height: 2 },
    node: (focused) => (
      <Tabs
        tabs={[
          { key: "a", label: "One" },
          { key: "b", label: "Two" },
        ]}
        selected="a"
        onSelect={nothing}
        body={() => <Line>body</Line>}
        focused={focused}
      />
    ),
  },
  {
    name: "select",
    size: { width: 14, height: 4 },
    node: (focused) => (
      <Select
        options={[
          { value: "a", label: "Alpha" },
          { value: "b", label: "Beta" },
        ]}
        value="a"
        onChange={nothing}
        focused={focused}
      />
    ),
    press: "enter",
  },
  {
    name: "picker",
    size: { width: 12, height: 1 },
    node: (focused) => <PickerField text="ada" onOpen={nothing} focused={focused} />,
  },
  {
    name: "list",
    size: { width: 12, height: 4 },
    node: (focused) => (
      <List
        title="List"
        items={["one", "two"]}
        itemKey={(item) => item}
        cursor="two"
        onCursorChange={nothing}
        focused={focused}
      />
    ),
  },
  {
    name: "tree",
    size: { width: 14, height: 5 },
    node: (focused) => (
      <Tree
        nodes={TREE}
        open={new Set(["a"])}
        onOpenChange={nothing}
        cursor="b"
        onCursorChange={nothing}
        focused={focused}
      />
    ),
  },
  {
    name: "table",
    size: { width: 18, height: 4 },
    node: (focused) => (
      <Table
        rows={[
          { id: 1, state: "done" },
          { id: 2, state: "late" },
        ]}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        sort={{ column: "id", direction: "ascending" }}
        cursor={1}
        onCursorChange={nothing}
        focused={focused}
      />
    ),
  },
  {
    name: "form",
    size: { width: 20, height: 6 },
    node: (focused) => (
      <Form
        fields={FIELDS}
        values={{ title: "Ship", urgent: false }}
        onChange={nothing}
        messages={{ title: "Needed" }}
        onSubmit={nothing}
        onCancel={nothing}
        focused={focused}
      />
    ),
  },
  {
    name: "dialog",
    size: { width: 20, height: 5 },
    node: (focused) => (
      <Dialog
        title="Sure?"
        buttons={[
          { key: "yes", label: "Yes" },
          { key: "no", label: "No" },
        ]}
        onButton={nothing}
        onCancel={nothing}
        focused={focused}
        width={20}
      />
    ),
  },
];

async function drawn(theme: Theme, node: ReactNode, size: { width: number; height: number }) {
  const look = { theme, icons: ICONS.unicode };
  const setup = await mount(inKit(node, look), { ...size, ...rendererColours(look) });
  await step(setup);
  return setup;
}

test("each widget part draws in its own token, focused and not", async () => {
  const described: string[] = [];
  for (const widget of WIDGETS) {
    for (const focused of [false, true]) {
      const setup = await drawn(SYNTHETIC, widget.node(focused), widget.size);
      if (focused && widget.press === "enter") {
        await step(setup, () => setup.mockInput.pressEnter());
      }
      const frame = setup.captureSpans();
      expect({ widget: widget.name, stray: strayColours(frame, SYNTHETIC) }).toEqual({
        widget: widget.name,
        stray: [],
      });
      described.push(`${widget.name}${focused ? ", focused" : ""}`, describeFrame(frame));
    }
  }
  expect(described.join("\n")).toMatchSnapshot();
});

const PAGE = [
  "# Heading",
  "",
  "Some **bold**, `code` and a [link](https://x.y). [[#1]] and [[Gone]].",
  "",
  "- [ ] a task",
  "- [x] done",
  "",
  "> quoted",
  "",
  "::: callout tone=warning Careful",
  "body",
  ":::",
  "",
  "```ts",
  'const a = "s"; // note',
  "```",
  "",
  "```mermaid",
  "flowchart TD",
  "  a([Start]) --> b{Ready?}",
  "  b -- yes --> c[(Store)]",
  "```",
  "",
  "| A | B |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "::bogus",
  "",
  "::progress",
  "",
  "::ticket-list",
  "",
  "::ticket-table columns=id,title,status,tags,assignee",
].join("\n");

/** A ticket in each status category, for the ticket blocks. */
const DATA = {
  project: projectState({
    statuses: (["backlog", "unstarted", "started", "complete"] as const).map((category, index) => ({
      id: index + 1,
      name: category,
      category,
      position: index,
      isStarting: category === "unstarted",
      isFixed: category === "backlog",
    })),
    tickets: (["backlog", "unstarted", "started", "complete"] as const).map((category, index) =>
      ticketRecord(index + 1, `A ${category} ticket`, category, { tags: ["t"], assignee: "ada" }),
    ),
  }),
};

describe("in every theme, every cell is a token of the theme", () => {
  for (const theme of [SYNTHETIC, ...THEMES]) {
    test(`the widgets in ${theme.name}`, async () => {
      const setup = await drawn(
        theme,
        <box flexDirection="column">
          {WIDGETS.map((widget, index) => (
            <box key={widget.name} height={widget.size.height} width={widget.size.width}>
              {widget.node(index % 2 === 0)}
            </box>
          ))}
        </box>,
        { width: 30, height: 40 },
      );
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
    });

    test(`the reader in ${theme.name}`, async () => {
      const setup = await drawn(theme, <Reader title="Page" body={PAGE} data={DATA} focused />, {
        width: 60,
        height: 60,
      });
      expect(setup.captureCharFrame()).toContain("◐ started");
      expect(setup.captureCharFrame()).toContain("< Ready? >");
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
    });
  }
});
