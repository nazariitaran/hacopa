import { expect, test } from "bun:test";
import type { ReactNode } from "react";
import { renderersPerTest } from "./harness.ts";

const mount = renderersPerTest();
const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);

async function rowsOf(node: ReactNode, width: number, height: number): Promise<string[]> {
  const setup = await mount(node, { width, height });
  return setup
    .captureCharFrame()
    .split("\n")
    .map((row) => row.trimEnd());
}

function framedScrollbox(scrollboxProps: Record<string, number>) {
  return (
    <box flexDirection="column" height={10}>
      <text content="HEADER" />
      <scrollbox {...scrollboxProps}>
        {lines.map((line) => (
          <text key={line} content={line} />
        ))}
      </scrollbox>
      <text content="FOOTER" />
    </box>
  );
}

test("a growing scrollbox pushes its header and footer out of the frame", async () => {
  const rows = await rowsOf(framedScrollbox({ flexGrow: 1 }), 20, 10);
  expect(rows.join("\n")).not.toContain("HEADER");
  expect(rows.join("\n")).not.toContain("FOOTER");
});

test("minHeight 0 alone does not keep a scrollbox's header and footer", async () => {
  const rows = await rowsOf(framedScrollbox({ flexGrow: 1, minHeight: 0 }), 20, 10);
  expect(rows.join("\n")).not.toContain("HEADER");
});

test("flexBasis 0 on a growing scrollbox keeps its header and footer", async () => {
  const rows = await rowsOf(framedScrollbox({ flexGrow: 1, flexBasis: 0 }), 20, 10);
  expect(rows[0]).toBe("HEADER");
  expect(rows[9]).toBe("FOOTER");
});

function headerOver(content: ReactNode, headerProps: Record<string, number>) {
  return (
    <box flexDirection="column" height={6}>
      <box border {...headerProps}>
        <text content="HEAD" />
      </box>
      <box flexDirection="column" flexGrow={1}>
        {content}
      </box>
    </box>
  );
}

const tallContent = lines.slice(0, 10).map((line) => <text key={line} content={line} />);

test("a bordered header shrinks to its border when the content below is too tall", async () => {
  const rows = await rowsOf(headerOver(tallContent, {}), 20, 6);
  expect(rows[0]).toStartWith("┌");
  expect(rows[1]).toStartWith("└");
  expect(rows.join("\n")).not.toContain("HEAD");
});

test("flexShrink 0 keeps a bordered header whole", async () => {
  const rows = await rowsOf(headerOver(tallContent, { flexShrink: 0 }), 20, 6);
  expect(rows[1]).toContain("HEAD");
  expect(rows[2]).toStartWith("└");
});

test("rows that do not fit a column overlap: some lines are missing", async () => {
  const rows = await rowsOf(headerOver(tallContent, { flexShrink: 0 }), 20, 6);
  const shown = rows.slice(3).filter((row) => row.startsWith("line"));
  expect(shown.length).toBe(3);
  expect(shown).not.toEqual(["line 0", "line 1", "line 2"]);
});

function columns(columnProps: Record<string, number>, first: ReactNode) {
  const props = { flexGrow: 1, border: true, ...columnProps };
  return (
    <box flexDirection="row" width={30}>
      <box {...props}>{first}</box>
      <box {...props}>
        <text content="B" />
      </box>
      <box {...props}>
        <text content="C" />
      </box>
    </box>
  );
}

const longWord = <text content="averyveryverylongwordwithoutspaces" wrapMode="none" />;

test("growing columns without flexBasis 0 take their content's width, and the last collapses", async () => {
  const rows = await rowsOf(columns({}, longWord), 30, 4);
  expect(rows[0]).toBe("┌───────────────────────┐┌─┐┌┐");
});

const equalColumns = "┌────────┐┌────────┐┌────────┐";

test("growing columns with flexBasis 0 share the width equally", async () => {
  expect((await rowsOf(columns({ flexBasis: 0 }, longWord), 30, 4))[0]).toBe(equalColumns);
});

test("minWidth 0 changes nothing for columns with flexBasis 0", async () => {
  expect((await rowsOf(columns({ flexBasis: 0, minWidth: 0 }, longWord), 30, 4))[0]).toBe(
    equalColumns,
  );
});

test("a column with flexBasis 0 shrinks below a fixed-width child without minWidth 0", async () => {
  const wide = <box width={20} height={1} />;
  expect((await rowsOf(columns({ flexBasis: 0 }, wide), 30, 4))[0]).toBe(equalColumns);
});

const sentence = "The quick brown fox jumps over the lazy dog";

test("truncate on an unwrapped text cuts the middle with three dots", async () => {
  const rows = await rowsOf(<text content={sentence} truncate wrapMode="none" width={20} />, 30, 3);
  expect(rows[0]).toBe("The quic... lazy dog");
});

test("truncate on a wrapping text has no effect: the text wraps", async () => {
  const rows = await rowsOf(<text content={sentence} truncate width={20} />, 30, 4);
  expect(rows.slice(0, 3)).toEqual(["The quick brown fox", "jumps over the lazy", "dog"]);
});

test("an unwrapped text without truncate is clipped at the end with no mark", async () => {
  const rows = await rowsOf(<text content={sentence} wrapMode="none" width={20} />, 30, 3);
  expect(rows[0]).toBe("The quick brown fox");
});

test("a box title that does not fit is dropped; one that fits is drawn", async () => {
  const rows = await rowsOf(
    <box flexDirection="column">
      <box border title="A title that is far too long" width={12} height={3} />
      <box border title="Fits" width={12} height={3} />
    </box>,
    30,
    6,
  );
  expect(rows[0]).toBe("┌──────────┐");
  expect(rows[3]).toBe("┌─Fits─────┐");
});
