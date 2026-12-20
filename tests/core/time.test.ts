import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { isoTime, localDateTime } from "../../src/core/time.ts";

describe("localDateTime", () => {
  test("gives the local date and time to the minute", () => {
    const at = new Date(2026, 10, 23, 14, 5, 59, 999).toISOString();
    expect(localDateTime(at)).toBe("2026-11-23 14:05");
  });

  test("pads the month, the day, the hour and the minute", () => {
    const at = new Date(2027, 0, 2, 3, 4).toISOString();
    expect(localDateTime(at)).toBe("2027-01-02 03:04");
  });

  test("formats in the zone TZ names, not in UTC", async () => {
    const module = join(import.meta.dir, "../../src/core/time.ts");
    const script = `const { localDateTime } = await import(${JSON.stringify(module)});
console.log(localDateTime("2026-11-23T20:00:00.000Z"));
console.log(localDateTime("2026-11-23T03:00:00.000Z"));`;
    const inZone = async (zone: string) => {
      const child = Bun.spawn([process.execPath, "-e", script], {
        env: { ...process.env, TZ: zone },
        stdout: "pipe",
      });
      expect(await child.exited).toBe(0);
      return (await new Response(child.stdout).text()).trim().split("\n");
    };
    expect(await inZone("Asia/Kolkata")).toEqual(["2026-11-24 01:30", "2026-11-23 08:30"]);
    expect(await inZone("America/Los_Angeles")).toEqual(["2026-11-23 12:00", "2026-11-22 19:00"]);
    expect(await inZone("UTC")).toEqual(["2026-11-23 20:00", "2026-11-23 03:00"]);
  });

  test("gives back a text that is not a time as it is", () => {
    expect(localDateTime("not a time")).toBe("not a time");
  });
});

test("times are ISO 8601 in UTC", () => {
  expect(isoTime(0)).toBe("1970-01-01T00:00:00.000Z");
});
