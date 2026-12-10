import { describe, expect, test } from "bun:test";
import { bodyLines } from "../../src/core/body-lines.ts";

describe("bodyLines", () => {
  test("no body has no lines", () => {
    expect(bodyLines(null)).toEqual([]);
    expect(bodyLines(undefined)).toEqual([]);
    expect(bodyLines("")).toEqual([]);
  });

  test("a final line break does not start another line", () => {
    expect(bodyLines("one\ntwo")).toEqual(["one", "two"]);
    expect(bodyLines("one\ntwo\n")).toEqual(["one", "two"]);
    expect(bodyLines("\n")).toEqual([""]);
  });

  test("blank lines inside the body count", () => {
    expect(bodyLines("# Title\n\nText\n\n\nEnd")).toEqual(["# Title", "", "Text", "", "", "End"]);
    expect(bodyLines("one\n\n")).toEqual(["one", ""]);
  });

  test("CRLF line breaks split as LF ones do", () => {
    expect(bodyLines("one\r\ntwo\r\n")).toEqual(["one", "two"]);
  });
});
