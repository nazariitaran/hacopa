import { describe, expect, test } from "bun:test";
import {
  CHECK_INTERVAL_MS,
  isCheckDue,
  isCompiledBinary,
  isNewer,
  parseVersion,
  RELEASES_URL,
  updateCacheOf,
  updateNotice,
  upgradeCommand,
  versionFromLatestJson,
  versionFromReleaseLocation,
} from "../../src/core/update-check.ts";

describe("versions", () => {
  test("x.y.z with or without a v parses; a prerelease and anything else does not", () => {
    expect(parseVersion("1.2.3")).toEqual([1, 2, 3]);
    expect(parseVersion("v10.0.12")).toEqual([10, 0, 12]);
    for (const text of ["1.2", "1.2.3-rc.1", "1.2.3.4", "V1.2.3", " 1.2.3", "", "a.b.c"]) {
      expect(parseVersion(text)).toBeUndefined();
    }
  });

  test("newer compares each number, not the text", () => {
    expect(isNewer("1.10.0", "1.9.0")).toBe(true);
    expect(isNewer("2.0.0", "1.99.99")).toBe(true);
    expect(isNewer("1.0.1", "1.0.0")).toBe(true);
    expect(isNewer("1.0.0", "1.0.0")).toBe(false);
    expect(isNewer("0.9.0", "1.0.0")).toBe(false);
    expect(isNewer("nonsense", "1.0.0")).toBe(false);
  });
});

describe("the sources' answers", () => {
  test("latest.json names the version", () => {
    expect(versionFromLatestJson('{"version":"1.2.0"}')).toBe("1.2.0");
    expect(versionFromLatestJson('{"version":"v1.2.0"}')).toBe("1.2.0");
    for (const body of ["", "{", "null", "[]", '{"version":1}', '{"version":"1.2.0-rc.1"}']) {
      expect(versionFromLatestJson(body)).toBeUndefined();
    }
  });

  test("the latest-release redirect names the tag", () => {
    const base = "https://github.com/nazariitaran/hacopa/releases";
    expect(versionFromReleaseLocation(`${base}/tag/v1.2.0`)).toBe("1.2.0");
    expect(versionFromReleaseLocation(`${base}/tag/v1.2.0-beta`)).toBeUndefined();
    // With no release, GitHub sends the releases page.
    expect(versionFromReleaseLocation(base)).toBeUndefined();
    expect(versionFromReleaseLocation(null)).toBeUndefined();
    expect(versionFromReleaseLocation(`${base}/tag/%E0%A4%A`)).toBeUndefined();
  });
});

describe("the cache", () => {
  test("only a time and a version or null read as a cache", () => {
    expect(updateCacheOf({ checkedAt: 5, latest: "1.0.0" })).toEqual({
      checkedAt: 5,
      latest: "1.0.0",
    });
    expect(updateCacheOf({ checkedAt: 5, latest: null })).toEqual({ checkedAt: 5, latest: null });
    for (const value of [
      null,
      "x",
      {},
      { checkedAt: "5", latest: null },
      { checkedAt: Number.NaN, latest: null },
      { checkedAt: 5 },
      { checkedAt: 5, latest: "soon" },
      { checkedAt: 5, latest: "v1.0.0" },
    ]) {
      expect(updateCacheOf(value)).toBeUndefined();
    }
  });

  test("a check is due with no cache, a day after the last, or when the clock went back", () => {
    const now = 1_000_000_000_000;
    expect(isCheckDue(undefined, now)).toBe(true);
    expect(isCheckDue({ checkedAt: now - CHECK_INTERVAL_MS + 1, latest: null }, now)).toBe(false);
    expect(isCheckDue({ checkedAt: now - CHECK_INTERVAL_MS, latest: null }, now)).toBe(true);
    expect(isCheckDue({ checkedAt: now + 1, latest: null }, now)).toBe(true);
  });
});

describe("the install", () => {
  test("a compiled binary runs from Bun's virtual folder", () => {
    expect(isCompiledBinary("/$bunfs/root/hacopa")).toBe(true);
    expect(isCompiledBinary("/Users/me/hacopa/src/main.ts")).toBe(false);
  });

  test("a Homebrew install is upgraded with brew; another is pointed at the releases", () => {
    const cellar = "/opt/homebrew/Cellar/hacopa/1.0.0/bin/hacopa";
    expect(upgradeCommand(cellar)).toBe("brew upgrade hacopa");
    expect(upgradeCommand("/home/linuxbrew/.linuxbrew/Cellar/hacopa/1.0.0/bin/hacopa")).toBe(
      "brew upgrade hacopa",
    );
    expect(upgradeCommand("/usr/local/bin/hacopa")).toBeUndefined();
    expect(updateNotice("1.2.0", "brew upgrade hacopa")).toBe(
      "hacopa 1.2.0 is available: brew upgrade hacopa",
    );
    expect(updateNotice("1.2.0", undefined)).toBe(`hacopa 1.2.0 is available: ${RELEASES_URL}`);
  });
});
