import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rgbToHex, SyntaxStyle, TreeSitterClient } from "@opentui/core";
import { useState } from "react";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

const SOURCE = `import { readFile } from "node:fs/promises";

export async function load(path: string): Promise<number> {
  const text = await readFile(path, "utf8");
  // count the lines
  return text.split("\\n").length;
}
`;

const INIT_TIMEOUT_MS = 10_000;

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms),
    ),
  ]);
}

// A data folder of its own, so the worker never writes into the user's ~/.local/share.
const dataPath = mkdtempSync(join(tmpdir(), "opentui-tree-sitter-"));
const client = new TreeSitterClient({ dataPath });

beforeAll(async () => {
  const start = performance.now();
  await withTimeout(client.initialize(), INIT_TIMEOUT_MS, "tree-sitter initialize()");
  console.log(`tree-sitter initialize(): ${(performance.now() - start).toFixed(1)} ms`);
});

afterAll(async () => {
  await client.destroy();
  rmSync(dataPath, { recursive: true, force: true });
});

describe("the Tree-sitter worker", () => {
  test("starts and highlights TypeScript from the grammars bundled in @opentui/core", async () => {
    const start = performance.now();
    const result = await withTimeout(
      client.highlightOnce(SOURCE, "typescript"),
      INIT_TIMEOUT_MS,
      "highlightOnce",
    );
    const ms = performance.now() - start;
    const groups = new Set(result.highlights?.map(([, , group]) => group));
    console.log(
      `highlightOnce: ${result.highlights?.length} ranges, ${groups.size} groups, ${ms.toFixed(1)} ms`,
    );
    expect(result.error).toBeUndefined();
    expect(result.highlights?.length ?? 0).toBeGreaterThan(20);
    expect(groups.has("keyword")).toBe(true);
    expect(groups.has("string")).toBe(true);
    expect(groups.has("comment")).toBe(true);
  });

  test("creates empty cache folders in its data folder and downloads no file for a bundled grammar", () => {
    const entries = readdirSync(dataPath, { recursive: true, withFileTypes: true });
    expect(entries.filter((entry) => !entry.isDirectory())).toEqual([]);
    expect(entries.map((entry) => entry.name).sort()).toEqual([
      "languages",
      "queries",
      "tree-sitter",
    ]);
  });
});

let showCode: (style: SyntaxStyle) => void = () => {};

function CodeBlock() {
  const [style, setStyle] = useState<SyntaxStyle | null>(null);
  showCode = setStyle;
  if (!style) return <text content="waiting" />;
  return (
    <code content={SOURCE} filetype="typescript" syntaxStyle={style} treeSitterClient={client} />
  );
}

describe("<code>", () => {
  test("draws a TypeScript block with the style's colours once the highlights arrive", async () => {
    const setup = await mount(<CodeBlock />, { width: 70, height: 10 });
    const style = SyntaxStyle.fromStyles(
      {
        keyword: { fg: "#ff0000" },
        string: { fg: "#00ff00" },
        comment: { fg: "#0000ff" },
        default: { fg: "#ffffff" },
      },
      setup.renderer.nativeScene,
    );
    await step(setup, () => showCode(style));
    await setup.waitFor(() => {
      const colours = new Set(
        setup
          .captureSpans()
          .lines.flatMap((line) => line.spans)
          .map((span) => rgbToHex(span.fg)),
      );
      return colours.has("#ff0000") && colours.has("#00ff00") && colours.has("#0000ff");
    });
    expect(setup.captureCharFrame()).toContain("export async function load");
  });
});
