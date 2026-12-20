import { describe, expect, test } from "bun:test";
import {
  CODE_FILETYPES,
  codeFiletype,
  FENCE_NAMES,
} from "../../../../src/core/markdown/syntax/filetypes.ts";

describe("fence names", () => {
  test("every registered fence name resolves in any case and covers every supported filetype", () => {
    for (const [name, filetype] of Object.entries(FENCE_NAMES)) {
      expect(codeFiletype(name)).toBe(filetype);
      expect(codeFiletype(name.toUpperCase())).toBe(filetype);
    }
    expect(new Set(Object.values(FENCE_NAMES))).toEqual(new Set(CODE_FILETYPES));
  });

  test("common aliases resolve to their canonical filetypes", () => {
    expect(codeFiletype("js")).toBe("javascript");
    expect(codeFiletype("TypeScript")).toBe("typescript");
    expect(codeFiletype("BASH")).toBe("sh");
    expect(codeFiletype("py")).toBe("python");
    expect(codeFiletype("C#")).toBe("csharp");
    expect(codeFiletype("rs")).toBe("rust");
    expect(codeFiletype("yml")).toBe("yaml");
    expect(codeFiletype("Dockerfile")).toBe("dockerfile");
  });

  test("any other name, or none, draws plain", () => {
    for (const name of ["", "ruby", "rb", "fortran", "constructor", "toString", "__proto__"]) {
      expect(codeFiletype(name)).toBeUndefined();
    }
  });
});
