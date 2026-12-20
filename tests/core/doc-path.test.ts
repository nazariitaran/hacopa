import { describe, expect, test } from "bun:test";
import { isWithin, leafName, pagePath, parentPath } from "../../src/core/doc-path.ts";

describe("page and folder paths", () => {
  test("parentPath and leafName split a path at its last separator", () => {
    expect(parentPath("Guides/Deep/Inner")).toBe("Guides/Deep");
    expect(parentPath("Guides")).toBe("");
    expect(leafName("Guides/Deep/Inner")).toBe("Inner");
    expect(leafName("Guides")).toBe("Guides");
  });

  test("isWithin holds for the folder and what is below it, not a folder that shares a prefix", () => {
    expect(isWithin("Guides", "Guides")).toBe(true);
    expect(isWithin("Guides/Deep", "Guides")).toBe(true);
    expect(isWithin("Guidesx", "Guides")).toBe(false);
  });

  test("pagePath puts the folder's path before the page's name", () => {
    expect(pagePath({ name: "Install", folder: "Guides/Deep" })).toBe("Guides/Deep/Install");
    expect(pagePath({ name: "Install", folder: null })).toBe("Install");
  });
});
