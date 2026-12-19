import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import type { ColourToken } from "../../../src/core/themes/tokens.ts";
import { until } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { cellColours, columnOf, lines, rowOf } from "../widgets/helpers.tsx";
import { docsProject, mountDocs } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(async () => {
  await closeHandles();
});

const TYPESCRIPT = [
  "```ts",
  'import { readFile } from "node:fs/promises";',
  "// count the lines",
  "export const answer = 42;",
  "```",
].join("\n");

/** The colour of the first cell of `text` on the first row that holds it. */
function colourOf(setup: Mounted, text: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  if (row < 0) return undefined;
  const column = columnOf(lines(frame)[row] ?? "", text);
  return cellColours(setup.captureSpans(), row)[column]?.fg;
}

/** A token's colour in the dark theme, which the tests draw in. */
const colour = (token: ColourToken) => HACOPA.colours[token];

const COLOURED: Record<string, ColourToken> = {
  import: "syntaxKeyword",
  '"node:fs/promises"': "syntaxString",
  "// count": "syntaxComment",
  "42": "syntaxNumber",
};

describe("code block syntax highlighting", () => {
  test("a TypeScript block draws in syntax token colours immediately, with no Tree-sitter client or files", async () => {
    const xdg = mkdtempSync(join(tmpdir(), "hacopa-xdg-"));
    const saved = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = xdg;
    try {
      const loaded = await docsProject({ pages: [{ name: "Code", body: TYPESCRIPT }] });
      const { setup } = await mountDocs(mount, loaded);
      await until(setup, () => setup.captureCharFrame().includes("export const answer"));
      for (const [text, token] of Object.entries(COLOURED)) {
        expect({ text, colour: colourOf(setup, text) }).toEqual({ text, colour: colour(token) });
      }
      expect(colourOf(setup, "answer")).toBe(colour("text"));
      expect(readdirSync(xdg)).toEqual([]);
      const homeEntries = readdirSync(loaded.fixture.env.HACOPA_HOME ?? "");
      expect(homeEntries).not.toContain("tree-sitter");
      const singletons = (globalThis as Record<symbol, Record<string, unknown> | undefined>)[
        Symbol.for("@opentui/core/singleton")
      ];
      expect(singletons?.["tree-sitter-client"]).toBeUndefined();
    } finally {
      if (saved === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = saved;
      rmSync(xdg, { recursive: true, force: true });
    }
  });

  test("a code block holding escape sequences draws them as plain characters, in colour", async () => {
    const body = [
      "```ts",
      'const hostile = "\x1b]52;c;aGFja2Vk\x07clip\x1b[31mred\x1b[0m";',
      "```",
    ].join("\n");
    const loaded = await docsProject({ pages: [{ name: "Code", body }] });
    const { setup } = await mountDocs(mount, loaded);
    await until(setup, () => setup.captureCharFrame().includes("const hostile"));
    const frame = setup.captureCharFrame();
    expect(frame).toContain('const hostile = "clipred";');
    expect(frame).not.toContain("\x1b");
    expect(colourOf(setup, "const")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, '"clipred"')).toBe(colour("syntaxString"));
  });

  test("supported languages highlight in colour while unsupported and unnamed fences draw plain", async () => {
    const body = [
      "```python",
      "def answer():",
      '    return "forty-two"  # a comment',
      "```",
      "",
      "```c#",
      "public static int Count = 7;",
      "```",
      "",
      "```zig",
      'const std = @import("std");',
      "```",
      "",
      "```patch",
      "@@ -1 +1 @@",
      "-old_line",
      "+new_line",
      "```",
      "",
      "```ruby",
      'let plain_ruby = "unchanged";',
      "```",
      "",
      "```",
      "import nothing",
      "```",
    ].join("\n");
    const loaded = await docsProject({ pages: [{ name: "Code", body }] });
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 50 });
    await until(setup, () => setup.captureCharFrame().includes("import nothing"));
    expect(colourOf(setup, "def")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, "return")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, '"forty-two"')).toBe(colour("syntaxString"));
    expect(colourOf(setup, "# a comment")).toBe(colour("syntaxComment"));
    expect(colourOf(setup, "public")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, "int")).toBe(colour("syntaxType"));
    expect(colourOf(setup, "7")).toBe(colour("syntaxNumber"));
    expect(colourOf(setup, "@import")).toBe(colour("syntaxFunction"));
    expect(colourOf(setup, '"std"')).toBe(colour("syntaxString"));
    expect(colourOf(setup, "@@ -1 +1 @@")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, "-old_line")).toBe(colour("syntaxDeleted"));
    expect(colourOf(setup, "+new_line")).toBe(colour("syntaxInserted"));
    // Resize and scroll preserve the colours.
    await step(setup, () => setup.resize(110, 46));
    await step(setup, () => setup.resize(120, 50));
    expect(colourOf(setup, "# a comment")).toBe(colour("syntaxComment"));
    // Unsupported language (ruby) and unnamed fences stay plain.
    for (const text of ["let plain_ruby", '"unchanged"', "import nothing"]) {
      expect({ text, colour: colourOf(setup, text) }).toEqual({ text, colour: colour("text") });
    }
  });

  test("a markdown fence holding a python fence highlights both without creating any Tree-sitter files", async () => {
    const loaded = await docsProject({
      pages: [
        {
          name: "Code",
          body: ["````md", "# Inside", "", "```python", "return 42", "```", "````"].join("\n"),
        },
      ],
    });
    const { setup } = await mountDocs(mount, loaded);
    await until(setup, () => setup.captureCharFrame().includes("return 42"));
    expect(colourOf(setup, "# Inside")).toBe(colour("syntaxHeading"));
    expect(colourOf(setup, "return")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, "42")).toBe(colour("syntaxNumber"));
    expect(readdirSync(loaded.fixture.env.HACOPA_HOME ?? "")).not.toContain("tree-sitter");
  });
});
