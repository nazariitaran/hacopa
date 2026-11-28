import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import type { Fields } from "../../../../src/log/logger.ts";
import {
  type CodeClient,
  type CodeHighlighter,
  createHighlighter,
} from "../../../../src/tui/widgets/markdown/highlighter.ts";
import { ReaderModel } from "../../../../src/tui/widgets/markdown/reader-model.ts";

/** A client that answers each text with one keyword over its first character, and counts. */
function counting() {
  const asked: string[] = [];
  const client: CodeClient = {
    async highlightOnce(content) {
      asked.push(content);
      return { highlights: [[0, 1, "keyword"]] };
    },
    destroy: async () => {},
  };
  return { asked, client };
}

function logSpy() {
  const lines: Fields[] = [];
  return { lines, log: { warn: (_event: string, fields: Fields = {}) => void lines.push(fields) } };
}

function readerInput(body: string, highlighter: CodeHighlighter) {
  return {
    page: parsePage(body),
    source: body,
    icons: ICONS.unicode,
    colours: DARK.colours,
    focused: false,
    highlighter,
  };
}

/** A reader model over the page, laid out at a width, as the reader would draw it. */
function modelOver(body: string, highlighter: CodeHighlighter, onChange?: () => void): ReaderModel {
  const model = new ReaderModel(readerInput(body, highlighter), onChange);
  model.setWidth(40);
  model.setHeight(10);
  return model;
}

/** How many code lines of the laid-out page hold the keyword colour. */
function colouredLines(model: ReaderModel): number {
  return (model.layout()?.lines ?? []).filter((line) =>
    line.runs.some((run) => run.style.fg === "syntaxKeyword"),
  ).length;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await Bun.sleep(1);
}

describe("the highlighter", () => {
  test("a page with more blocks than the highlighter keeps settles: each text is asked for once, and all are coloured", async () => {
    const { asked, client } = counting();
    const highlighter = createHighlighter({ client: () => client });
    const body = Array.from({ length: 260 }, (_, n) => `\`\`\`ts\nlet n${n} = ${n};\n\`\`\``).join(
      "\n\n",
    );
    const model = modelOver(body, highlighter);
    model.layout();
    await settle();
    model.setWidth(30);
    model.layout();
    await settle();
    expect(asked.length).toBe(260);
    expect(new Set(asked).size).toBe(260);
    expect(colouredLines(model)).toBe(260);
  });

  test("colours that come after the reader moved to another page or went lay nothing out", async () => {
    for (const leave of ["another page", "unmount"] as const) {
      const gate = Promise.withResolvers<void>();
      const { client } = counting();
      const highlighter = createHighlighter({ client: () => client, ready: gate.promise });
      let changes = 0;
      const model = modelOver("```ts\nlet a;\n```", highlighter, () => changes++);
      model.layout();
      if (leave === "unmount") model.dispose();
      else model.update(readerInput("Plain words", highlighter));
      const before = changes;
      gate.resolve();
      await settle();
      expect({ leave, changes: changes - before }).toEqual({ leave, changes: 0 });
    }
  });

  test("makes no client before ready resolves", async () => {
    let made = 0;
    const { client } = counting();
    const ready = Promise.withResolvers<void>();
    const highlighter = createHighlighter({
      client: () => {
        made++;
        return client;
      },
      ready: ready.promise,
    });
    const answer = highlighter.request([{ filetype: "typescript", text: "let a;" }]);
    await settle();
    expect(made).toBe(0);
    ready.resolve();
    expect((await answer)[0]).toEqual([{ start: 0, end: 1, token: "syntaxKeyword" }]);
    expect(made).toBe(1);
  });

  test("a page whose fences are built-in, unsupported or unnamed never makes a Tree-sitter client", async () => {
    let made = 0;
    const highlighter = createHighlighter({
      client: () => {
        made++;
        return counting().client;
      },
    });
    const model = modelOver(
      "```python\ndef answer():\n    return 42\n```\n\n```rust\nlet x = 1;\n```\n\n```\nplain\n```\n\n    indented",
      highlighter,
    );
    model.layout();
    await settle();
    expect(made).toBe(0);
    // Built-in python block is already coloured on the first layout.
    expect(colouredLines(model)).toBe(2);
  });

  test("built-in languages stay coloured even after the Tree-sitter client fails", async () => {
    const highlighter = createHighlighter({
      client: () => {
        throw new Error("no worker");
      },
    });
    expect(await highlighter.request([{ filetype: "typescript", text: "const a = 1;" }])).toEqual([
      undefined,
    ]);
    const spans = highlighter.colours("python", "return 42");
    expect(spans).toEqual([
      { start: 0, end: 6, token: "syntaxKeyword" },
      { start: 7, end: 9, token: "syntaxNumber" },
    ]);
  });

  for (const [name, highlightOnce] of [
    ["rejects", () => Promise.reject(new Error("worker gone"))],
    ["answers with an error", async () => ({ error: "Failed to parse content" })],
  ] as const) {
    test(`a request that ${name} logs one line, is not asked again, and the client serves other texts`, async () => {
      const { asked, client } = counting();
      const { lines, log } = logSpy();
      const highlighter = createHighlighter({
        client: () => ({
          highlightOnce: (content, filetype) =>
            content === "bad" ? highlightOnce() : client.highlightOnce(content, filetype),
          destroy: client.destroy,
        }),
        log,
      });
      const bad = { filetype: "typescript", text: "bad" } as const;
      expect(await highlighter.request([bad])).toEqual([undefined]);
      expect(await highlighter.request([bad])).toEqual([undefined]);
      expect(lines).toEqual([{ timedOut: false, chars: 3 }]);
      const [good] = await highlighter.request([{ filetype: "typescript", text: "good" }]);
      expect(good).toEqual([{ start: 0, end: 1, token: "syntaxKeyword" }]);
      expect(asked).toEqual(["good"]);
    });
  }

  test("a client that cannot be made leaves the text plain, logs one line and is not tried again", async () => {
    let made = 0;
    const { lines, log } = logSpy();
    const highlighter = createHighlighter({
      client: () => {
        made++;
        throw new Error("no worker");
      },
      log,
    });
    const answers = await highlighter.request([
      { filetype: "typescript", text: "a" },
      { filetype: "zig", text: "b" },
    ]);
    expect(answers).toEqual([undefined, undefined]);
    expect(await highlighter.request([{ filetype: "typescript", text: "c" }])).toEqual([undefined]);
    expect(made).toBe(1);
    expect(lines).toEqual([{ timedOut: false, chars: 1 }]);
  });

  test("a timeout logs one line though it cuts the other requests short, and a quit mid-request logs none", async () => {
    const { lines, log } = logSpy();
    let fail = () => {};
    const highlighter = createHighlighter({
      client: () => ({
        highlightOnce: (content) =>
          new Promise((_, reject) => {
            if (content !== "hangs") fail = () => reject(new Error("TreeSitter client destroyed"));
          }),
        destroy: async () => fail(),
      }),
      timeoutMs: 20,
      log,
    });
    await highlighter.request([
      { filetype: "typescript", text: "hangs" },
      { filetype: "typescript", text: "cut short" },
    ]);
    expect(lines).toEqual([{ timedOut: true, chars: 5 }]);

    const quiet = logSpy();
    const quitting = createHighlighter({
      client: () => ({
        highlightOnce: () =>
          new Promise((_, reject) => {
            fail = () => reject(new Error("TreeSitter client destroyed"));
          }),
        destroy: async () => fail(),
      }),
      log: quiet.log,
    });
    const answer = quitting.request([{ filetype: "typescript", text: "a" }]);
    await settle();
    await quitting.dispose();
    expect(await answer).toEqual([undefined]);
    expect(quiet.lines).toEqual([]);
  });

  test("dispose waits for the client's destroy, and returns after the timeout when it hangs", async () => {
    let destroying = 0;
    const highlighter = createHighlighter({
      client: () => ({
        highlightOnce: async () => ({ highlights: [] }),
        destroy: () => {
          destroying++;
          return new Promise(() => {});
        },
      }),
      timeoutMs: 30,
    });
    await highlighter.request([{ filetype: "typescript", text: "a" }]);
    const started = performance.now();
    await Promise.all([highlighter.dispose(), highlighter.dispose()]);
    expect(performance.now() - started).toBeGreaterThanOrEqual(25);
    expect(destroying).toBe(1);
  });
});
