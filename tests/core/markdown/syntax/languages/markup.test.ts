import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the HTML and XML tokenizer", () => {
  test("html: doctype, comments, tags, attributes, entities, embedded style and script safety", () => {
    const code = [
      "<!DOCTYPE html>",
      "<!-- page -->",
      '<div class="hero" data-n=3>',
      "  <style>body { margin: 0px; }</style>",
      "  <script>const ok = a < b && c > d;</script>",
      '  <a href="/a?x=1&amp;y=2">Tom &amp; Jerry</a>',
      "</div>",
    ].join("\n");
    const spans = tokenizeCode("html", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "<!DOCTYPE")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "html")).toBe("syntaxType");
    expect(tokenOf(code, spans, "<!-- page -->")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "div")).toBe("syntaxType");
    expect(tokenOf(code, spans, "class")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"hero"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "margin")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "0px")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "&amp;")).toBe("syntaxEscape");
    // The closing </div> after <script> with `<` inside is still recognised as a tag.
    const closingDiv = code.lastIndexOf("div");
    expect(tokenOf(code, spans, "div", closingDiv)).toBe("syntaxType");
  });

  test("xml: processing instructions, CDATA, namespaced tags, attributes and comments", () => {
    const code = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<!-- icon -->",
      '<svg:g xlink:href="x">',
      "  <![CDATA[<raw>&text</raw>]]>",
      "</svg:g>",
    ].join("\n");
    const spans = tokenizeCode("xml", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "<?xml")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "version")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"1.0"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "<!-- icon -->")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "svg:g")).toBe("syntaxType");
    expect(tokenOf(code, spans, "xlink:href")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "<![CDATA[")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "<raw>&text</raw>")).toBe("syntaxString");
    expect(tokenOf(code, spans, "]]>")).toBe("syntaxKeyword");
  });
});
