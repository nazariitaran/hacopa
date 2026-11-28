import { describe, expect, test } from "bun:test";
import {
  CAPTURE_TOKENS,
  CODE_FILETYPES,
  codeFiletype,
  isTokenizerFiletype,
  isTreeSitterFiletype,
  syntaxSpans,
  syntaxToken,
  TOKENIZER_FILETYPES,
  TREE_SITTER_FILETYPES,
} from "../../src/core/syntax.ts";
import { COLOUR_TOKENS } from "../../src/core/themes/tokens.ts";
import { BUNDLED_QUERIES, captureNames } from "../opentui/queries.ts";

describe("fence names", () => {
  test("the usual names of the bundled and built-in languages, in any case", () => {
    const names: [string, string][] = [
      ["js", "javascript"],
      ["jsx", "javascript"],
      ["mjs", "javascript"],
      ["cjs", "javascript"],
      ["javascript", "javascript"],
      ["ts", "typescript"],
      ["mts", "typescript"],
      ["cts", "typescript"],
      ["typescript", "typescript"],
      ["TypeScript", "typescript"],
      ["tsx", "typescriptreact"],
      ["zig", "zig"],
      ["md", "markdown"],
      ["markdown", "markdown"],
      ["sh", "sh"],
      ["bash", "sh"],
      ["BASH", "sh"],
      ["zsh", "sh"],
      ["shell", "sh"],
      ["python", "python"],
      ["py", "python"],
      ["Python", "python"],
      ["json", "json"],
      ["jsonc", "json"],
      ["css", "css"],
      ["html", "html"],
      ["htm", "html"],
      ["xml", "xml"],
      ["svg", "xml"],
      ["c#", "csharp"],
      ["C#", "csharp"],
      ["cs", "csharp"],
      ["csharp", "csharp"],
      ["java", "java"],
      ["lua", "lua"],
      ["php", "php"],
    ];
    for (const [name, filetype] of names) expect(codeFiletype(name)).toBe(filetype as never);
    expect(new Set(names.map(([, filetype]) => filetype))).toEqual(new Set(CODE_FILETYPES));
    expect([...TREE_SITTER_FILETYPES, ...TOKENIZER_FILETYPES]).toEqual([...CODE_FILETYPES]);
    for (const filetype of TREE_SITTER_FILETYPES) {
      expect(isTreeSitterFiletype(filetype)).toBe(true);
      expect(isTokenizerFiletype(filetype)).toBe(false);
    }
    for (const filetype of TOKENIZER_FILETYPES) {
      expect(isTreeSitterFiletype(filetype)).toBe(false);
      expect(isTokenizerFiletype(filetype)).toBe(true);
    }
  });

  test("any other name, or none, has no grammar", () => {
    for (const name of ["", "rust", "rs", "fortran", "constructor", "toString", "__proto__"]) {
      expect(codeFiletype(name)).toBeUndefined();
    }
  });
});

describe("capture names", () => {
  test("every name the bundled queries use has an entry, its own or a parent's", () => {
    const unmapped: string[] = [];
    for (const [, query] of BUNDLED_QUERIES) {
      for (const name of captureNames(query)) {
        const parts = name.split(".");
        const known = parts.some((_, end) =>
          CAPTURE_TOKENS.has(parts.slice(0, parts.length - end).join(".")),
        );
        // The helper captures a query uses in its predicates draw in the text colour.
        if (!known && !name.startsWith("_")) unmapped.push(name);
      }
    }
    expect(unmapped).toEqual([]);
  });

  test("each entry is a syntax token or the text colour", () => {
    for (const token of CAPTURE_TOKENS.values()) {
      if (token !== null) {
        expect(COLOUR_TOKENS).toContain(token);
        expect(token.startsWith("syntax")).toBe(true);
      }
    }
  });

  test("a name takes its own entry, else its parent's, else the text colour", () => {
    expect(syntaxToken("keyword")).toBe("syntaxKeyword");
    expect(syntaxToken("keyword.return")).toBe("syntaxKeyword");
    expect(syntaxToken("punctuation.special")).toBe("syntaxOperator");
    expect(syntaxToken("punctuation.bracket")).toBe("syntaxPunctuation");
    expect(syntaxToken("markup.heading.1")).toBe("syntaxHeading");
    expect(syntaxToken("variable.member")).toBe("syntaxProperty");
    expect(syntaxToken("variable.parameter")).toBeNull();
    expect(syntaxToken("_attr")).toBeNull();
    expect(syntaxToken("spell")).toBeNull();
    expect(syntaxToken("constructor")).toBe("syntaxFunction");
    expect(syntaxToken("toString")).toBeNull();
  });
});

describe("syntax spans", () => {
  test("captures in order become stretches of one colour, neighbours of one colour joined", () => {
    expect(
      syntaxSpans([
        [0, 5, "keyword"],
        [6, 7, "variable"],
        [8, 9, "operator"],
        [10, 12, "number"],
        [12, 13, "number"],
      ]),
    ).toEqual([
      { start: 0, end: 5, token: "syntaxKeyword" },
      { start: 8, end: 9, token: "syntaxOperator" },
      { start: 10, end: 13, token: "syntaxNumber" },
    ]);
  });

  test("of overlapping captures the most specific name wins, then the later one", () => {
    expect(
      syntaxSpans([
        [0, 10, "function.method"],
        [2, 4, "variable.member"],
        [3, 6, "keyword"],
      ]),
    ).toEqual([
      { start: 0, end: 2, token: "syntaxFunction" },
      { start: 2, end: 4, token: "syntaxProperty" },
      { start: 4, end: 10, token: "syntaxFunction" },
    ]);
    expect(
      syntaxSpans([
        [0, 4, "string"],
        [0, 4, "comment"],
      ]),
    ).toEqual([{ start: 0, end: 4, token: "syntaxComment" }]);
  });

  test("a capture in the text colour wins nothing, and an empty one is dropped", () => {
    expect(
      syntaxSpans([
        [0, 4, "comment"],
        [0, 4, "spell"],
        [2, 2, "keyword"],
      ]),
    ).toEqual([{ start: 0, end: 4, token: "syntaxComment" }]);
  });
});
