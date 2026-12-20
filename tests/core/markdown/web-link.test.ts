import { describe, expect, test } from "bun:test";
import { webLinkUrl } from "../../../src/core/markdown/web-link.ts";

describe("webLinkUrl", () => {
  test("http, https and mailto links pass, whatever the scheme's case", () => {
    expect(webLinkUrl("https://example.com/a?b=c#d")).toBe("https://example.com/a?b=c#d");
    expect(webLinkUrl("http://example.com")).toBe("http://example.com");
    expect(webLinkUrl("HTTPS://Example.com")).toBe("HTTPS://Example.com");
    expect(webLinkUrl("mailto:me@example.com")).toBe("mailto:me@example.com");
  });

  test("any other href gives none", () => {
    for (const href of [
      "",
      "Install",
      "/docs/page",
      "./x.md",
      "#anchor",
      "example.com",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "data:text/html,x",
      "ftp://example.com",
      "vscode://file/x",
      " https://example.com",
      "https:example.com",
    ]) {
      expect(webLinkUrl(href)).toBeUndefined();
    }
  });

  test("spaces, controls and characters past ASCII are percent-encoded; existing escapes stay", () => {
    expect(webLinkUrl("https://x.y/a b")).toBe("https://x.y/a%20b");
    expect(webLinkUrl("https://x.y/ü")).toBe("https://x.y/%C3%BC");
    expect(webLinkUrl("https://x.y/\x1b]8;;evil\x07")).toBe("https://x.y/%1B]8;;evil%07");
    expect(webLinkUrl("https://x.y/\x9c\x7f\n")).toBe("https://x.y/%C2%9C%7F%0A");
    expect(webLinkUrl("https://x.y/%20")).toBe("https://x.y/%20");
  });
});
