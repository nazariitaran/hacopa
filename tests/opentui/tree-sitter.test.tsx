import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type CodeRenderable, rgbToHex, SyntaxStyle, TreeSitterClient } from "@opentui/core";
import { useState } from "react";
import { FETCH_SPY_TAG } from "./fetch-spy.ts";
import { renderersPerTest, step } from "./harness.ts";
import { BUNDLED_QUERIES, captureNames } from "./queries.ts";

const mount = renderersPerTest();

const SOURCE = `import { readFile } from "node:fs/promises";

export async function load(path: string): Promise<number> {
  const text = await readFile(path, "utf8");
  // count the lines
  return text.split("\\n").length;
}
`;

const INIT_TIMEOUT_MS = 10_000;
const PROBE_TIMEOUT_MS = 20_000;

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: Timer | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} took longer than ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function highlight(client: TreeSitterClient, content: string, filetype: string) {
  return withTimeout(client.highlightOnce(content, filetype), INIT_TIMEOUT_MS, "highlightOnce");
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => entry.name);
}

function entriesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true }).map(String).sort();
}

// A data folder of its own, so the worker never writes into the user's ~/.local/share.
const dataPath = mkdtempSync(join(tmpdir(), "opentui-tree-sitter-"));
const client = new TreeSitterClient({ dataPath });

// A client whose worker reports every fetch it tries and fails it.
const spyDataPath = mkdtempSync(join(tmpdir(), "opentui-tree-sitter-spy-"));
const SPY_WORKER = new URL("./fetch-spy.worker.ts", import.meta.url).href;
const spyClient = new TreeSitterClient({ dataPath: spyDataPath, workerPath: SPY_WORKER });
const spyLog: { type: string; message: string }[] = [];
spyClient.on("worker:log", (type, message) => spyLog.push({ type, message }));

function fetchesTried(log: { message: string }[]): string[] {
  return log
    .filter(({ message }) => message.startsWith(`${FETCH_SPY_TAG} `))
    .map(({ message }) => message.slice(FETCH_SPY_TAG.length + 1));
}

beforeAll(async () => {
  const start = performance.now();
  await withTimeout(client.initialize(), INIT_TIMEOUT_MS, "tree-sitter initialize()");
  console.log(`tree-sitter initialize(): ${(performance.now() - start).toFixed(1)} ms`);
  await withTimeout(spyClient.initialize(), INIT_TIMEOUT_MS, "spy client initialize()");
});

afterAll(async () => {
  await client.destroy();
  await spyClient.destroy();
  rmSync(dataPath, { recursive: true, force: true });
  rmSync(spyDataPath, { recursive: true, force: true });
});

describe("the Tree-sitter worker", () => {
  test("starts and highlights TypeScript from the grammars bundled in @opentui/core", async () => {
    const start = performance.now();
    const result = await highlight(client, SOURCE, "typescript");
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
    expect(filesIn(dataPath)).toEqual([]);
    expect(entriesIn(dataPath)).toEqual([
      "tree-sitter",
      "tree-sitter/languages",
      "tree-sitter/queries",
    ]);
  });
});

const BUNDLED_SAMPLES: [filetype: string, content: string][] = [
  ["javascript", "const answer = 42; // the answer\n"],
  ["typescript", "const answer: number = 42;\n"],
  ["typescriptreact", "const view = <box title='x'>{answer}</box>;\n"],
  ["zig", 'const std = @import("std");\npub fn main() void {}\n'],
  ["markdown", "# Title\n\nSome *text* and `code`.\n"],
];

describe("a language with no bundled grammar", () => {
  test("python, or no language, gets no parser and the worker tries no download", async () => {
    const before = spyLog.length;
    const python = await highlight(spyClient, "def answer():\n    return 42\n", "python");
    const none = await highlight(spyClient, "plain words\n", "");
    const preloaded = await withTimeout(
      spyClient.preloadParser("python"),
      INIT_TIMEOUT_MS,
      "preloadParser",
    );
    console.log(`python: ${JSON.stringify(python)}`);
    console.log(`no language: ${JSON.stringify(none)}`);
    console.log(`preloadParser("python"): ${preloaded}`);
    expect(python.highlights).toBeUndefined();
    expect(python.error).toBeUndefined();
    expect(python.warning).toBe("No parser available for filetype python");
    expect(none.highlights).toBeUndefined();
    expect(none.warning).toBe("No parser available for filetype ");
    expect(preloaded).toBe(false);
    expect(fetchesTried(spyLog.slice(before))).toEqual([]);
  });

  test("a markdown text's python fence asks the worker for python, which finds no parser and tries no download", async () => {
    const before = spyLog.length;
    const text = [
      "# Fences",
      "",
      "```python",
      "def answer():",
      "    return 42",
      "```",
      "",
      "```typescript",
      "const answer: number = 42;",
      "```",
      "",
    ].join("\n");
    const result = await highlight(spyClient, text, "markdown");
    const injected = new Set(
      (result.highlights ?? []).flatMap(([, , , meta]) =>
        meta?.injectionLang ? [meta.injectionLang] : [],
      ),
    );
    const log = spyLog.slice(before);
    console.log(`markdown injections highlighted: ${[...injected].sort().join(", ")}`);
    console.log(`worker log: ${log.map(({ type, message }) => `${type}: ${message}`).join(" | ")}`);
    expect(result.error).toBeUndefined();
    expect(injected.has("typescript")).toBe(true);
    expect(injected.has("python")).toBe(false);
    expect(log).toContainEqual({
      type: "warn",
      message: "No parser found for injection language: python",
    });
    expect(fetchesTried(log)).toEqual([]);
  });

  test("every bundled grammar and query loads from a local file in @opentui/core/assets, and the data folder holds no file", async () => {
    for (const [filetype, content] of BUNDLED_SAMPLES) {
      const result = await highlight(spyClient, content, filetype);
      expect(result.error).toBeUndefined();
      expect(result.highlights?.length ?? 0).toBeGreaterThan(0);
    }
    const assets = dirname(Bun.resolveSync("@opentui/core/parser.worker", import.meta.dir));
    const sources = spyLog.flatMap(({ message }) => {
      const match = /^(Loading from local path|Downloading from URL): (.*)$/.exec(message);
      return match ? [`${match[1]}: ${match[2]}`] : [];
    });
    console.log(`sources: ${sources.map((line) => line.replace(assets, "<core>")).join(" | ")}`);
    expect(sources.length).toBe(13);
    for (const line of sources) {
      expect(line.startsWith(`Loading from local path: ${join(assets, "assets")}/`)).toBe(true);
    }
    expect(fetchesTried(spyLog)).toEqual([]);
    console.log(`data folder: ${JSON.stringify(entriesIn(spyDataPath))}`);
    expect(filesIn(spyDataPath)).toEqual([]);
    expect(entriesIn(spyDataPath)).toEqual([
      "tree-sitter",
      "tree-sitter/languages",
      "tree-sitter/queries",
    ]);
  });

  test("a parser registered with an http source makes the worker fetch it, and a fetch replaced in the worker stops it", async () => {
    const urlDataPath = mkdtempSync(join(tmpdir(), "opentui-tree-sitter-url-"));
    const urlClient = new TreeSitterClient({ dataPath: urlDataPath, workerPath: SPY_WORKER });
    const log: { type: string; message: string }[] = [];
    urlClient.on("worker:log", (type, message) => log.push({ type, message }));
    try {
      await withTimeout(urlClient.initialize(), INIT_TIMEOUT_MS, "url client initialize()");
      urlClient.addFiletypeParser({
        filetype: "python",
        wasm: "http://127.0.0.1:9/tree-sitter-python.wasm",
        queries: { highlights: ["http://127.0.0.1:9/highlights.scm"] },
      });
      const result = await highlight(urlClient, "answer = 42\n", "python");
      console.log(`fetches tried: ${JSON.stringify(fetchesTried(log))}`);
      expect(result.warning).toBe("No parser available for filetype python");
      expect(fetchesTried(log)).toEqual(["http://127.0.0.1:9/tree-sitter-python.wasm"]);
      expect(filesIn(urlDataPath)).toEqual([]);
    } finally {
      await urlClient.destroy();
      rmSync(urlDataPath, { recursive: true, force: true });
    }
  });
});

describe("the bundled highlight queries", () => {
  test("name these captures", () => {
    const all = new Set<string>();
    for (const [grammar, query] of BUNDLED_QUERIES) {
      const names = captureNames(query);
      console.log(`${grammar}: ${names.join(" ")}`);
      for (const name of names) all.add(name);
    }
    console.log(`all: ${[...all].sort().join(" ")}`);
    expect(all.has("keyword")).toBe(true);
    expect(all.has("string")).toBe(true);
    expect(all.has("comment")).toBe(true);
  });
});

let showCode: (style: SyntaxStyle) => void = () => {};
let shownCode: CodeRenderable | null = null;

function CodeBlock() {
  const [style, setStyle] = useState<SyntaxStyle | null>(null);
  showCode = setStyle;
  if (!style) return <text content="waiting" />;
  return (
    <code
      ref={(code: CodeRenderable | null) => {
        shownCode = code;
      }}
      content={SOURCE}
      filetype="typescript"
      syntaxStyle={style}
      treeSitterClient={client}
    />
  );
}

function defaultClientExists(): boolean {
  const bag = (globalThis as Record<symbol, Record<string, unknown> | undefined>)[
    Symbol.for("@opentui/core/singleton")
  ];
  return bag?.["tree-sitter-client"] !== undefined;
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

  test("with the treeSitterClient prop uses that client, and OpenTUI's default client is never created", async () => {
    const setup = await mount(<CodeBlock />, { width: 70, height: 10 });
    const style = SyntaxStyle.fromStyles(
      { default: { fg: "#ffffff" } },
      setup.renderer.nativeScene,
    );
    await step(setup, () => showCode(style));
    expect(shownCode?.treeSitterClient).toBe(client);
    expect(defaultClientExists()).toBe(false);
  });

  test(
    "without the prop uses OpenTUI's default client, created at the first <code> and writing to $XDG_DATA_HOME/opentui at the first highlight",
    async () => {
      const xdgDataHome = mkdtempSync(join(tmpdir(), "opentui-xdg-"));
      const home = mkdtempSync(join(tmpdir(), "opentui-home-"));
      const ownDataPath = mkdtempSync(join(tmpdir(), "opentui-own-"));
      try {
        const child = Bun.spawn(
          [process.execPath, join(import.meta.dir, "default-client.probe.ts"), ownDataPath],
          {
            env: {
              ...process.env,
              XDG_DATA_HOME: xdgDataHome,
              HOME: home,
              BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const exited = await withTimeout(
          child.exited,
          PROBE_TIMEOUT_MS,
          "the default client probe",
        ).catch((error: unknown) => {
          child.kill();
          throw error;
        });
        const stdout = await new Response(child.stdout).text();
        const stderr = await new Response(child.stderr).text();
        console.log(`default client probe: ${stdout.trim()}`);
        expect(stderr).toBe("");
        expect(exited).toBe(0);
        expect(JSON.parse(stdout)).toEqual({
          afterRendererStart: { defaultClient: false, xdg: [] },
          withClientProp: { usesGivenClient: true, defaultClient: false, xdg: [] },
          withoutClientProp: {
            usesDefaultClient: true,
            workerStarted: true,
            initialized: false,
            xdg: [],
          },
          afterFirstHighlight: {
            highlighted: true,
            xdg: [
              "opentui",
              "opentui/tree-sitter",
              "opentui/tree-sitter/languages",
              "opentui/tree-sitter/queries",
            ],
            ownDataPath: [],
          },
        });
        expect(readdirSync(home)).toEqual([]);
      } finally {
        for (const folder of [xdgDataHome, home, ownDataPath]) {
          rmSync(folder, { recursive: true, force: true });
        }
      }
    },
    PROBE_TIMEOUT_MS + 5_000,
  );
});
