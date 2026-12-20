import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the PHP tokenizer", () => {
  test("tags, attributes, variables, strings, interpolation, heredoc and member calls", () => {
    const code = [
      "<?php",
      "// controller",
      '#[Route("/api")]',
      "class Api {",
      "  public function run(int $id): string {",
      '    $msg = "hi $id\\n";',
      "    $raw = 'it\\'s ok';",
      "    $this->send($msg);",
      "    $doc = <<<EOF",
      "body line",
      "EOF;",
      "    return TRUE ? $raw : null;",
      "  }",
      "}",
      "?>",
    ].join("\n");
    const spans = tokenizeCode("php", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "<?php")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "// controller")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "Route")).toBe("syntaxType");
    expect(tokenOf(code, spans, "class")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "Api")).toBe("syntaxType");
    expect(tokenOf(code, spans, "run")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "int")).toBe("syntaxType");
    expect(tokenOf(code, spans, "$id")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "\\'")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "$this")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "->")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "send")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "body line")).toBe("syntaxString");
    expect(tokenOf(code, spans, "TRUE")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "null")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "?>")).toBe("syntaxKeyword");
  });
});
