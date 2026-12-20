import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the JSON tokenizer", () => {
  test("keys vs string values, escapes, numbers, booleans, null and jsonc comments", () => {
    const code = [
      "{",
      "  // config",
      '  "name": "ha\\u0063opa",',
      '  "count": -42.5e2,',
      '  "ok": true,',
      '  "empty": null',
      "}",
    ].join("\n");
    const spans = tokenizeCode("json", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "// config")).toBe("syntaxComment");
    expect(tokenOf(code, spans, '"name"')).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"ha')).toBe("syntaxString");
    expect(tokenOf(code, spans, "\\u0063")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "-42.5e2")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "true")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "null")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "{")).toBe("syntaxPunctuation");
  });
});
