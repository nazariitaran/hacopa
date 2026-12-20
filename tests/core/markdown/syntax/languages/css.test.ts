import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the CSS tokenizer", () => {
  test("comments, at-rules, selectors, properties, units, hex colours and functions", () => {
    const code = [
      "/* layout */",
      "@media (min-width: 768px) {",
      "  .card:hover {",
      "    --gap: 1.5rem;",
      "    display: flex;",
      "    color: #1e1e2e !important;",
      "    width: calc(100% - var(--gap));",
      "  }",
      "}",
    ].join("\n");
    const spans = tokenizeCode("css", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "/* layout */")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "@media")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "768px")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "card")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, ":hover")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "--gap")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "1.5rem")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "display")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "flex")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "#1e1e2e")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "!important")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "calc")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "100%")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "var")).toBe("syntaxFunction");
  });
});
