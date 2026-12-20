import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the Markdown tokenizer", () => {
  test("headings, quotes, lists, tasks, inline code, links, directives and nested fences", () => {
    const code = [
      "# Heading",
      "",
      "> quoted note",
      "- [x] see [[Setup]] and [docs](https://example.com) with `code`",
      "::: callout tone=tip",
      "```python",
      "def hi():",
      "    return 1",
      "```",
      ":::",
    ].join("\n");
    const spans = tokenizeCode("markdown", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "# Heading")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "> quoted note")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "[x]")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "[[Setup]]")).toBe("syntaxLink");
    expect(tokenOf(code, spans, "https://example.com")).toBe("syntaxLink");
    expect(tokenOf(code, spans, "`code`")).toBe("syntaxString");
    expect(tokenOf(code, spans, "::: callout")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "python")).toBe("syntaxType");
    expect(tokenOf(code, spans, "def")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "return")).toBe("syntaxKeyword");
  });

  test.each(["diff", "patch", "Diff"])("a nested %s fence is coloured as a diff", (lang) => {
    const body = "-old line\n+new line\n";
    const code = `\`\`\`${lang}\n${body}\`\`\`\n`;
    const start = code.indexOf(body);
    const spans = tokenizeCode("markdown", code);
    assertValidSpans(code, spans);
    const inner = spans.filter((s) => s.start >= start && s.end <= start + body.length);
    expect(inner).toEqual(
      tokenizeCode("diff", body).map((s) => ({ ...s, start: s.start + start, end: s.end + start })),
    );
    expect(inner.length).toBeGreaterThan(1);
  });

  test.each(["md", "markdown", "Markdown", "ruby", "constructor"])(
    "a nested %s fence is one string",
    (lang) => {
      const body = "# Heading\n";
      const code = `\`\`\`${lang}\n${body}\`\`\`\n`;
      const start = code.indexOf(body);
      const spans = tokenizeCode("markdown", code);
      expect(spans).toContainEqual({ start, end: start + body.length, token: "syntaxString" });
    },
  );
});
