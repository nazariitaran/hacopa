import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TreeSitterClient } from "@opentui/core";
import { GALLERY_CODE, GALLERY_HIGHLIGHTS } from "../../../scripts/widget-gallery.tsx";
import { TREE_SITTER_FILETYPES } from "../../../src/core/syntax.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import type { ColourToken } from "../../../src/core/themes/tokens.ts";
import { treeSitterFolder } from "../../../src/service/tree-sitter.ts";
import { appHighlighter } from "../../../src/tui/highlighting.ts";
import {
  type CodeClient,
  type CodeHighlighter,
  createHighlighter,
  treeSitterClient,
} from "../../../src/tui/widgets/markdown/highlighter.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { cellColours, columnOf, lines, rowOf } from "../widgets/helpers.tsx";
import { docsProject, mountDocs } from "./helpers.tsx";

const mount = mountPerTest();
const highlighters: CodeHighlighter[] = [];
afterEach(async () => {
  for (const highlighter of highlighters.splice(0)) await highlighter.dispose();
  await closeHandles();
});

const TYPESCRIPT = [
  "```ts",
  'import { readFile } from "node:fs/promises";',
  "// count the lines",
  "export const answer = 42;",
  "```",
].join("\n");

const WAIT_MS = 4_000;

/** Frames until the check holds, or fails after a while: the worker answers in its own time. */
async function until(setup: Mounted, check: () => boolean, ms = WAIT_MS): Promise<void> {
  const deadline = performance.now() + ms;
  while (!check()) {
    if (performance.now() > deadline) throw new Error("the check never held");
    await step(setup, () => Bun.sleep(10));
  }
}

/** The colour of the first cell of `text` on the first row that holds it. */
function colourOf(setup: Mounted, text: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  if (row < 0) return undefined;
  const column = columnOf(lines(frame)[row] ?? "", text);
  return cellColours(setup.captureSpans(), row)[column]?.fg;
}

/** A token's colour in the dark theme, which the tests draw in. */
const colour = (token: ColourToken) => DARK.colours[token];

/** A client that records each filetype it is asked for and passes the request on. */
function spying(client: CodeClient, asked: string[]): CodeClient {
  return {
    highlightOnce(content, filetype) {
      asked.push(filetype);
      return client.highlightOnce(content, filetype);
    },
    destroy: () => client.destroy(),
  };
}

function entries(folder: string): string[] {
  return readdirSync(folder, { recursive: true }).map(String).sort();
}

function files(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => entry.name);
}

/** The colours of the TypeScript sample, once they came. */
const COLOURED = (): Record<string, ColourToken> => ({
  import: "syntaxKeyword",
  '"node:fs/promises"': "syntaxString",
  "// count": "syntaxComment",
  "42": "syntaxNumber",
});

describe("code blocks in a bundled grammar", () => {
  test("a TypeScript block draws in the syntax tokens' colours, and the first frame draws it plain", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked: string[] = [];
    const loadedRef: { loaded?: LoadedApp } = {};
    const highlighter = createHighlighter({
      client: () => {
        const real = treeSitterClient(treeSitterFolder(loadedRef.loaded?.fixture.env));
        return {
          async highlightOnce(content, filetype) {
            asked.push(filetype);
            await gate;
            return real.highlightOnce(content, filetype);
          },
          destroy: () => real.destroy(),
        };
      },
    });
    highlighters.push(highlighter);
    const loaded = await docsProject({ pages: [{ name: "Code", body: TYPESCRIPT }] });
    loadedRef.loaded = loaded;
    const { setup } = await mountDocs(mount, loaded, { highlighter });
    await until(setup, () => setup.captureCharFrame().includes("export const answer"));
    // The block is drawn while the worker has not answered.
    await until(setup, () => asked.length > 0);
    for (const text of Object.keys(COLOURED())) expect(colourOf(setup, text)).toBe(colour("text"));
    release();
    await until(setup, () => colourOf(setup, "import") === colour("syntaxKeyword"));
    for (const [text, token] of Object.entries(COLOURED())) {
      expect({ text, colour: colourOf(setup, text) }).toEqual({ text, colour: colour(token) });
    }
    expect(colourOf(setup, "answer")).toBe(colour("text"));
    expect(asked).toEqual(["typescript"]);
  });

  test("with XDG_DATA_HOME an empty folder, it stays empty, and <data folder>/tree-sitter/ holds only the client's empty folders", async () => {
    const xdg = mkdtempSync(join(tmpdir(), "hacopa-xdg-"));
    const saved = process.env.XDG_DATA_HOME;
    process.env.XDG_DATA_HOME = xdg;
    try {
      const loaded = await docsProject({ pages: [{ name: "Code", body: TYPESCRIPT }] });
      const highlighter = appHighlighter(loaded.fixture.env);
      highlighters.push(highlighter);
      const { setup } = await mountDocs(mount, loaded, { highlighter });
      await until(setup, () => colourOf(setup, "import") === colour("syntaxKeyword"));
      expect(entries(xdg)).toEqual([]);
      const folder = treeSitterFolder(loaded.fixture.env);
      expect(folder).toBe(join(loaded.fixture.env.HACOPA_HOME ?? "", "tree-sitter"));
      expect(files(folder)).toEqual([]);
      expect(entries(folder)).toEqual([
        "tree-sitter",
        "tree-sitter/languages",
        "tree-sitter/queries",
      ]);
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
    const asked: string[] = [];
    const loadedRef: { loaded?: LoadedApp } = {};
    const highlighter = createHighlighter({
      client: () => {
        const real = treeSitterClient(treeSitterFolder(loadedRef.loaded?.fixture.env));
        return {
          highlightOnce(content, filetype) {
            asked.push(content);
            return real.highlightOnce(content, filetype);
          },
          destroy: () => real.destroy(),
        };
      },
    });
    highlighters.push(highlighter);
    const body = [
      "```ts",
      'const hostile = "\x1b]52;c;aGFja2Vk\x07clip\x1b[31mred\x1b[0m";',
      "```",
    ].join("\n");
    const loaded = await docsProject({ pages: [{ name: "Code", body }] });
    loadedRef.loaded = loaded;
    const { setup } = await mountDocs(mount, loaded, { highlighter });
    await until(setup, () => colourOf(setup, "const") === colour("syntaxKeyword"));
    const frame = setup.captureCharFrame();
    expect(frame).toContain('const hostile = "clipred";');
    expect(frame).not.toContain("\x1b");
    expect(colourOf(setup, '"clipred"')).toBe(colour("syntaxString"));
    expect(asked).toEqual(['const hostile = "clipred";']);
  });
});

describe("code blocks in built-in and unsupported languages", () => {
  test("built-in languages draw in colour without calling the Tree-sitter client, and unsupported or unnamed fences draw plain", async () => {
    const asked: string[] = [];
    const loadedRef: { loaded?: LoadedApp } = {};
    const highlighter = createHighlighter({
      client: () =>
        spying(treeSitterClient(treeSitterFolder(loadedRef.loaded?.fixture.env)), asked),
    });
    highlighters.push(highlighter);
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
      "```rust",
      'let plain_rust = "unchanged";',
      "```",
      "",
      "```",
      "import nothing",
      "```",
      "",
      TYPESCRIPT,
      "",
      "```zig",
      'const std = @import("std");',
      "```",
    ].join("\n");
    const loaded = await docsProject({ pages: [{ name: "Code", body }] });
    loadedRef.loaded = loaded;
    const { setup } = await mountDocs(mount, loaded, { highlighter, width: 120, height: 50 });
    await until(setup, () => colourOf(setup, "// count") === colour("syntaxComment"));
    await until(setup, () => colourOf(setup, '"std"') === colour("syntaxString"));
    // Built-in python and c# blocks are coloured in syntax tokens.
    expect(colourOf(setup, "def")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, "return")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, '"forty-two"')).toBe(colour("syntaxString"));
    expect(colourOf(setup, "# a comment")).toBe(colour("syntaxComment"));
    expect(colourOf(setup, "public")).toBe(colour("syntaxKeyword"));
    expect(colourOf(setup, "int")).toBe(colour("syntaxType"));
    expect(colourOf(setup, "7")).toBe(colour("syntaxNumber"));
    // The colours are kept: a resize or a scroll lays the page out again without asking.
    await step(setup, () => setup.resize(110, 46));
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.resize(120, 50));
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(colourOf(setup, "// count")).toBe(colour("syntaxComment"));
    // Unsupported language (rust) and unnamed fences stay plain.
    for (const text of ["let plain_rust", '"unchanged"', "import nothing"]) {
      expect({ text, colour: colourOf(setup, text) }).toEqual({ text, colour: colour("text") });
    }
    expect(asked.sort()).toEqual(["typescript", "zig"]);
    for (const filetype of asked) expect(TREE_SITTER_FILETYPES).toContain(filetype as never);
  });

  test("a markdown block holding a python fence: the worker finds no python parser, tries no download and writes no file", async () => {
    const loaded = await docsProject({
      pages: [
        {
          name: "Code",
          body: ["````md", "# Inside", "", "```python", "x = 1", "```", "````"].join("\n"),
        },
      ],
    });
    const folder = treeSitterFolder(loaded.fixture.env);
    const log: string[] = [];
    const highlighter = createHighlighter({
      client: () => {
        const client = treeSitterClient(folder);
        (client as TreeSitterClient).on("worker:log", (type, message) =>
          log.push(`${type}: ${message}`),
        );
        return client;
      },
    });
    highlighters.push(highlighter);
    const { setup } = await mountDocs(mount, loaded, { highlighter });
    await until(setup, () => colourOf(setup, "Inside") === colour("syntaxHeading"));
    expect(log).toContain("warn: No parser found for injection language: python");
    expect(log.filter((line) => /download/i.test(line))).toEqual([]);
    expect(files(folder)).toEqual([]);
  });
});

describe("a client that cannot be made", () => {
  test("leaves the block plain, writes one log line, and the app keeps working", async () => {
    let made = 0;
    const loaded = await docsProject({
      pages: [
        { name: "First", body: TYPESCRIPT },
        { name: "Second", body: "```js\nlet second = 2;\n```" },
      ],
    });
    const highlighter = createHighlighter({
      client: () => {
        made++;
        throw new Error("the worker did not start");
      },
      log: loaded.log,
    });
    highlighters.push(highlighter);
    const { setup, arrow } = await mountDocs(mount, loaded, { highlighter });
    await until(setup, () => made > 0);
    await step(setup);
    expect(colourOf(setup, "import")).toBe(colour("text"));
    await arrow("down");
    await until(setup, () => setup.captureCharFrame().includes("let second = 2;"));
    expect(colourOf(setup, "let second")).toBe(colour("text"));
    const failures = loaded
      .logText()
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((line) => line.event === "tui.highlight-failed");
    expect(failures.map(({ timedOut }) => timedOut)).toEqual([false]);
    expect(made).toBe(1);
  });
});

describe("a client that never answers", () => {
  test("leaves the block plain after the timeout, writes one log line, and the app keeps working", async () => {
    let destroyed = 0;
    let asked = 0;
    const silent: CodeClient = {
      highlightOnce: () => {
        asked++;
        return new Promise(() => {});
      },
      destroy: async () => {
        destroyed++;
      },
    };
    const loaded = await docsProject({
      pages: [
        { name: "First", body: TYPESCRIPT },
        { name: "Second", body: "```js\nlet second = 2;\n```" },
      ],
    });
    const highlighter = createHighlighter({
      client: () => silent,
      timeoutMs: 50,
      log: loaded.log,
    });
    highlighters.push(highlighter);
    const { setup, arrow } = await mountDocs(mount, loaded, { highlighter });
    await until(setup, () => destroyed > 0);
    await step(setup);
    for (const text of Object.keys(COLOURED())) expect(colourOf(setup, text)).toBe(colour("text"));
    const failures = loaded
      .logText()
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
      .filter((line) => line.event === "tui.highlight-failed");
    expect(failures.map(({ level, timedOut, chars }) => ({ level, timedOut, chars }))).toEqual([
      { level: "warn", timedOut: true, chars: 89 },
    ]);
    await arrow("down");
    await until(setup, () => setup.captureCharFrame().includes("let second = 2;"));
    expect(colourOf(setup, "let second")).toBe(colour("text"));
    expect(asked).toBe(1);
  });
});

describe("the widget gallery's recorded highlights", () => {
  test("are what OpenTUI's client gives for its TypeScript block", async () => {
    const folder = mkdtempSync(join(tmpdir(), "hacopa-gallery-ts-"));
    const client = treeSitterClient(folder);
    try {
      const answer = await Promise.race([
        client.highlightOnce(GALLERY_CODE.join("\n"), "typescript"),
        Bun.sleep(WAIT_MS).then(() => ({ highlights: undefined })),
      ]);
      expect(answer.highlights?.map(([start, end, capture]) => [start, end, capture])).toEqual(
        GALLERY_HIGHLIGHTS.map(([start, end, capture]) => [start, end, capture]),
      );
    } finally {
      await client.destroy();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
