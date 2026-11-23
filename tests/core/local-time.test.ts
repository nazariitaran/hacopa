import { describe, expect, test } from "bun:test";
import { localDateTime } from "../../src/core/local-time.ts";

describe("localDateTime", () => {
  test("gives the local date and time to the minute", () => {
    const at = new Date(2026, 10, 23, 14, 5, 59, 999).toISOString();
    expect(localDateTime(at)).toBe("2026-11-23 14:05");
  });

  test("pads the month, the day, the hour and the minute", () => {
    const at = new Date(2027, 0, 2, 3, 4).toISOString();
    expect(localDateTime(at)).toBe("2027-01-02 03:04");
  });

  test("gives back a text that is not a time as it is", () => {
    expect(localDateTime("not a time")).toBe("not a time");
  });
});
