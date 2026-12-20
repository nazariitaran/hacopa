import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the Lua tokenizer", () => {
  test("line/block comments, long strings, keywords, labels, stdlibs and calls", () => {
    const code = [
      "--[[ block comment ]]",
      "local function add(a, b)",
      '  local s = [=[raw "text"]=]',
      "  ::retry::",
      '  print "ok"',
      "  table.insert(items, a + b)",
      "  return nil ~= a and 0x1.fp+3",
      "end",
    ].join("\n");
    const spans = tokenizeCode("lua", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "--[[ block comment ]]")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "local")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "function")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "add")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, '[=[raw "text"]=]')).toBe("syntaxString");
    expect(tokenOf(code, spans, "retry")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "print")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "table")).toBe("syntaxType");
    expect(tokenOf(code, spans, "insert")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "nil")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "~=")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "0x1.fp+3")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "end")).toBe("syntaxKeyword");
  });
});
