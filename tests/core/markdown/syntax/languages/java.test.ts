import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the Java tokenizer", () => {
  test("annotations, keywords, types, constants, methods, text blocks and numbers", () => {
    const code = [
      "/** doc */",
      "public class Greeter {",
      "  private static final int MAX_LEN = 1_000;",
      "  @Override",
      "  public String toString() {",
      '    var msg = """',
      "      hello\\nworld",
      '      """;',
      "    System.out.println(msg);",
      "    return msg;",
      "  }",
      "}",
    ].join("\n");
    const spans = tokenizeCode("java", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "/** doc */")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "public")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "Greeter")).toBe("syntaxType");
    expect(tokenOf(code, spans, "int")).toBe("syntaxType");
    expect(tokenOf(code, spans, "MAX_LEN")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "1_000")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "@Override")).toBe("syntaxType");
    expect(tokenOf(code, spans, "String")).toBe("syntaxType");
    expect(tokenOf(code, spans, "toString")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "println")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "return")).toBe("syntaxKeyword");
  });
});
