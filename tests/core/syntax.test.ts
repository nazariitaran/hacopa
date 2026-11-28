import { describe, expect, test } from "bun:test";
import { CODE_FILETYPES, codeFiletype, FENCE_NAMES } from "../../src/core/syntax.ts";

describe("fence names", () => {
  test("every supported language and alias resolves in any case", () => {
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
    expect(new Set(Object.values(FENCE_NAMES))).toEqual(new Set(CODE_FILETYPES));
  });

  test("any other name, or none, draws plain", () => {
    for (const name of ["", "rust", "rs", "fortran", "constructor", "toString", "__proto__"]) {
      expect(codeFiletype(name)).toBeUndefined();
    }
  });
});
