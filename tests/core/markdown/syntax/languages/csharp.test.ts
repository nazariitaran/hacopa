import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the C# tokenizer", () => {
  test("directives, keywords, types, methods, verbatim and interpolated strings", () => {
    const code = [
      "#nullable enable",
      "using System;",
      "public record User(string Name) {",
      '  public string Greet() => $"Hi {Name}\\n";',
      '  var path = @"C:\\""dir""";',
      "  var n = 42m;",
      "  Console.WriteLine(path.Length);",
      "}",
    ].join("\n");
    const spans = tokenizeCode("csharp", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "#nullable")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "using")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "record")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "User")).toBe("syntaxType");
    expect(tokenOf(code, spans, "string")).toBe("syntaxType");
    expect(tokenOf(code, spans, "Greet")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, '$"Hi ')).toBe("syntaxString");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, '@"C:\\')).toBe("syntaxString");
    expect(tokenOf(code, spans, '""')).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "42m")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "Console")).toBe("syntaxType");
    expect(tokenOf(code, spans, "WriteLine")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "Length")).toBe("syntaxProperty");
  });
});
