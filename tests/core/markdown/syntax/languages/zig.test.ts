import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the Zig tokenizer", () => {
  test("comments, builtins, types, multiline strings, keywords, calls, punctuation and numbers", () => {
    const code = [
      "// entry point",
      'const std = @import("std");',
      "pub fn add(a: u32, b: i64) void {",
      "    const raw = \\\\multiline text",
      "    const nums = [2]u32{ 1, 2 };",
      "    const total = compute(a + b, nums[0..1]);",
      "    return std.debug.print(raw, .{42, total});",
      "}",
    ].join("\n");
    const spans = tokenizeCode("zig", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "// entry point")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "const")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "@import")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, '"std"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "pub")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "fn")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "add")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "u32")).toBe("syntaxType");
    expect(tokenOf(code, spans, "i64")).toBe("syntaxType");
    expect(tokenOf(code, spans, "void")).toBe("syntaxType");
    expect(tokenOf(code, spans, "\\\\multiline text")).toBe("syntaxString");
    expect(tokenOf(code, spans, "compute")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "..")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "+")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "debug")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "print")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "42")).toBe("syntaxNumber");
    for (const punct of ["(", ")", "[", "]", "{", "}", ";", ",", ":", "."]) {
      const from = punct === "." ? code.indexOf(".debug") : 0;
      expect(tokenOf(code, spans, punct, from)).toBe("syntaxPunctuation");
    }

    // An unrecognized character resets `expectFunc` and `afterDot`.
    const reset = "fn $ plain\na.#field";
    const resetSpans = tokenizeCode("zig", reset);
    assertValidSpans(reset, resetSpans);
    expect(tokenOf(reset, resetSpans, "plain")).toBeUndefined();
    expect(tokenOf(reset, resetSpans, "field")).toBeUndefined();
  });
});
