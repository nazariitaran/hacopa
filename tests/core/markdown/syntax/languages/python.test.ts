import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the Python tokenizer", () => {
  test("decorators, def/class, f-strings, raw/triple strings, comments, numbers and types", () => {
    const code = [
      "# compute total",
      "@dataclass",
      "class Item(BaseModel):",
      "    MAX_COUNT = 1_000",
      '    doc = """multi\\nline"""',
      '    raw = r"\\n"',
      "    def format(self, n: int) -> str:",
      '        return f"count={n + 1} {{ok}}" if True else None',
    ].join("\n");
    const spans = tokenizeCode("python", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "# compute total")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "@dataclass")).toBe("syntaxType");
    expect(tokenOf(code, spans, "class", code.indexOf("class Item"))).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "Item")).toBe("syntaxType");
    expect(tokenOf(code, spans, "BaseModel")).toBe("syntaxType");
    expect(tokenOf(code, spans, "MAX_COUNT")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "1_000")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, 'r"\\n"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "def")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "format")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "self")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "int")).toBe("syntaxType");
    expect(tokenOf(code, spans, "str")).toBe("syntaxType");
    expect(tokenOf(code, spans, "return")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, 'f"count=')).toBe("syntaxString");
    expect(tokenOf(code, spans, "{{")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "True")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "None")).toBe("syntaxNumber");
  });
});
