import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the JavaScript, TypeScript and TSX tokenizer", () => {
  test("imports, types, template literals, regexes, decorators and JSX", () => {
    const tsCode = [
      'import { readFile } from "node:fs/promises";',
      "// count lines",
      "@sealed",
      "export async function count(text: string): Promise<number> {",
      "  const re = /\\d+/gi;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: TS template literal sample
      "  const msg = `n=${text.length + 42n}\\n`;",
      "  return text.split('\\n').length;",
      "}",
    ].join("\n");
    const tsSpans = tokenizeCode("typescript", tsCode);
    assertValidSpans(tsCode, tsSpans);
    expect(tokenOf(tsCode, tsSpans, "import")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, '"node:fs/promises"')).toBe("syntaxString");
    expect(tokenOf(tsCode, tsSpans, "// count lines")).toBe("syntaxComment");
    expect(tokenOf(tsCode, tsSpans, "@sealed")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "export")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, "async")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, "function")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, "count", tsCode.indexOf("count("))).toBe("syntaxFunction");
    expect(tokenOf(tsCode, tsSpans, "string")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "Promise")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "number")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "/\\d+/gi")).toBe("syntaxString");
    expect(tokenOf(tsCode, tsSpans, "42n")).toBe("syntaxNumber");
    expect(tokenOf(tsCode, tsSpans, "split")).toBe("syntaxFunction");
    expect(tokenOf(tsCode, tsSpans, "length")).toBe("syntaxProperty");

    const jsCode = [
      "const ok = true && null;",
      "const list = [...items, greet(item.count)];",
      "const obj = { run: item.send(1) };",
    ].join("\n");
    const jsSpans = tokenizeCode("javascript", jsCode);
    assertValidSpans(jsCode, jsSpans);
    expect(tokenOf(jsCode, jsSpans, "const")).toBe("syntaxKeyword");
    expect(tokenOf(jsCode, jsSpans, "true")).toBe("syntaxNumber");
    expect(tokenOf(jsCode, jsSpans, "null")).toBe("syntaxNumber");
    expect(tokenOf(jsCode, jsSpans, "&&")).toBe("syntaxOperator");
    expect(tokenOf(jsCode, jsSpans, "...")).toBe("syntaxOperator");
    expect(tokenOf(jsCode, jsSpans, "greet")).toBe("syntaxFunction");
    expect(tokenOf(jsCode, jsSpans, "count")).toBe("syntaxProperty");
    expect(tokenOf(jsCode, jsSpans, "send")).toBe("syntaxFunction");
    for (const punct of ["(", ")", "[", "]", "{", "}", ",", ";", ":", "."]) {
      const from = punct === "." ? jsCode.indexOf(".count") : 0;
      expect(tokenOf(jsCode, jsSpans, punct, from)).toBe("syntaxPunctuation");
    }

    const tsxCode = 'const view = <Panel title="hi" count={42}><span /></Panel>;';
    const tsxSpans = tokenizeCode("typescriptreact", tsxCode);
    assertValidSpans(tsxCode, tsxSpans);
    expect(tokenOf(tsxCode, tsxSpans, "Panel")).toBe("syntaxType");
    expect(tokenOf(tsxCode, tsxSpans, "title")).toBe("syntaxProperty");
    expect(tokenOf(tsxCode, tsxSpans, '"hi"')).toBe("syntaxString");
    expect(tokenOf(tsxCode, tsxSpans, "count")).toBe("syntaxProperty");
    expect(tokenOf(tsxCode, tsxSpans, "42")).toBe("syntaxNumber");
    expect(tokenOf(tsxCode, tsxSpans, "span")).toBe("syntaxType");

    // A JSX closing tag resets `afterDot`, so a following identifier is not coloured as a property.
    const tsxReset = "const v = obj.</Panel> tail;";
    const tsxResetSpans = tokenizeCode("typescriptreact", tsxReset);
    assertValidSpans(tsxReset, tsxResetSpans);
    expect(tokenOf(tsxReset, tsxResetSpans, "tail")).toBeUndefined();
  });
});
