import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { CHECK_INTERVAL_MS, type UpdateSources } from "../../src/core/update-check.ts";
import {
  checkForUpdate,
  type Fetcher,
  updateCheckOffByEnv,
} from "../../src/service/update-check.ts";

const SOURCES: UpdateSources = {
  latestJson: "https://site.test/latest.json",
  latestRelease: "https://code.test/releases/latest",
};
const NOW = 1_800_000_000_000;
const BREW = "/opt/homebrew/Cellar/hacopa/1.0.0/bin/hacopa";

function freshEnv(): { HACOPA_HOME: string } {
  return { HACOPA_HOME: mkdtempSync(join(process.env.HACOPA_HOME as string, "update-")) };
}

/** A fetcher that answers by URL and records each call, method first. */
function fake(answers: Record<string, () => Response>): { fetcher: Fetcher; calls: string[] } {
  const calls: string[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    const answer = answers[url];
    if (answer === undefined) throw new TypeError("connection refused");
    return answer();
  };
  return { fetcher, calls };
}

const latestJson = (version: string) => () => Response.json({ version });
const redirectTo = (tag: string) => () =>
  new Response(null, {
    status: 302,
    headers: { location: `https://code.test/releases/tag/${tag}` },
  });

function cacheOf(env: { HACOPA_HOME: string }): unknown {
  return JSON.parse(readFileSync(join(env.HACOPA_HOME, "update-check.json"), "utf8"));
}

const options = (fetcher: Fetcher, now = NOW) => ({
  current: "1.0.0",
  now,
  executable: BREW,
  sources: SOURCES,
  fetcher,
});

describe("checkForUpdate", () => {
  test("latest.json answers first; a newer version is news with the upgrade command", async () => {
    const env = freshEnv();
    const { fetcher, calls } = fake({ [SOURCES.latestJson]: latestJson("1.2.0") });
    const check = await checkForUpdate(env, options(fetcher));
    expect(check).toEqual({
      news: { latest: "1.2.0", command: "brew upgrade hacopa" },
      requested: true,
      answered: true,
    });
    expect(calls).toEqual([`GET ${SOURCES.latestJson}`]);
    expect(cacheOf(env)).toEqual({ checkedAt: NOW, latest: "1.2.0" });
  });

  test("when latest.json fails, the release redirect answers", async () => {
    for (const broken of [
      () => new Response("gone", { status: 404 }),
      () => new Response("<html>", { status: 200 }),
      undefined,
    ]) {
      const env = freshEnv();
      const { fetcher, calls } = fake({
        ...(broken === undefined ? {} : { [SOURCES.latestJson]: broken }),
        [SOURCES.latestRelease]: redirectTo("v1.1.0"),
      });
      const check = await checkForUpdate(env, options(fetcher));
      expect(check.news).toEqual({ latest: "1.1.0", command: "brew upgrade hacopa" });
      expect(calls).toEqual([`GET ${SOURCES.latestJson}`, `HEAD ${SOURCES.latestRelease}`]);
    }
  });

  test("the same or an older version is no news", async () => {
    for (const version of ["1.0.0", "0.9.0"]) {
      const { fetcher } = fake({ [SOURCES.latestJson]: latestJson(version) });
      const check = await checkForUpdate(freshEnv(), options(fetcher));
      expect(check).toEqual({ news: null, requested: true, answered: true });
    }
  });

  test("an install outside Homebrew gets no command", async () => {
    const { fetcher } = fake({ [SOURCES.latestJson]: latestJson("1.2.0") });
    const check = await checkForUpdate(freshEnv(), {
      ...options(fetcher),
      executable: "/usr/local/bin/hacopa",
    });
    expect(check.news).toEqual({ latest: "1.2.0", command: undefined });
  });

  test("within a day of the last check, the cached answer stands and nothing is asked", async () => {
    const env = freshEnv();
    await checkForUpdate(env, options(fake({ [SOURCES.latestJson]: latestJson("1.2.0") }).fetcher));
    const { fetcher, calls } = fake({ [SOURCES.latestJson]: latestJson("1.3.0") });
    const later = NOW + CHECK_INTERVAL_MS - 1;
    const check = await checkForUpdate(env, options(fetcher, later));
    expect(check).toEqual({
      news: { latest: "1.2.0", command: "brew upgrade hacopa" },
      requested: false,
      answered: false,
    });
    expect(calls).toEqual([]);
    const next = await checkForUpdate(env, options(fetcher, NOW + CHECK_INTERVAL_MS));
    expect(next.news?.latest).toBe("1.3.0");
    expect(calls).toHaveLength(1);
  });

  test("when no source answers, it waits a day too, keeping the version it knew", async () => {
    const env = freshEnv();
    writeFileSync(
      join(env.HACOPA_HOME, "update-check.json"),
      JSON.stringify({ checkedAt: NOW - CHECK_INTERVAL_MS, latest: "1.1.0" }),
    );
    const { fetcher, calls } = fake({});
    const check = await checkForUpdate(env, options(fetcher));
    expect(check).toEqual({
      news: { latest: "1.1.0", command: "brew upgrade hacopa" },
      requested: true,
      answered: false,
    });
    expect(calls).toHaveLength(2);
    expect(cacheOf(env)).toEqual({ checkedAt: NOW, latest: "1.1.0" });
  });

  test("with no cache and no source answering, null is kept and nothing is asked for a day", async () => {
    const env = freshEnv();
    const { fetcher, calls } = fake({
      [SOURCES.latestJson]: () => new Response("busy", { status: 503 }),
      [SOURCES.latestRelease]: () => new Response("no redirect", { status: 200 }),
    });
    expect(await checkForUpdate(env, options(fetcher))).toEqual({
      news: null,
      requested: true,
      answered: false,
    });
    expect(cacheOf(env)).toEqual({ checkedAt: NOW, latest: null });
    const again = await checkForUpdate(env, options(fetcher, NOW + 1000));
    expect(again.requested).toBe(false);
    expect(calls).toHaveLength(2);
  });

  test("each request carries a timeout and is not redirected", async () => {
    const inits: RequestInit[] = [];
    const fetcher: Fetcher = async (_url, init) => {
      inits.push(init);
      throw new TypeError("connection refused");
    };
    await checkForUpdate(freshEnv(), options(fetcher));
    expect(inits).toHaveLength(2);
    for (const init of inits) {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.redirect).toBe("manual");
    }
  });

  test("a latest.json too large to be one is not read whole, and the redirect answers", async () => {
    const { fetcher } = fake({
      [SOURCES.latestJson]: () => new Response("x".repeat(1_000_000)),
      [SOURCES.latestRelease]: redirectTo("v1.4.0"),
    });
    expect((await checkForUpdate(freshEnv(), options(fetcher))).news?.latest).toBe("1.4.0");
  });

  test("a cache that does not read is checked again and written over", async () => {
    const env = freshEnv();
    writeFileSync(join(env.HACOPA_HOME, "update-check.json"), "{not json");
    const { fetcher, calls } = fake({ [SOURCES.latestJson]: latestJson("1.2.0") });
    expect((await checkForUpdate(env, options(fetcher))).news?.latest).toBe("1.2.0");
    expect(calls).toHaveLength(1);
    expect(cacheOf(env)).toEqual({ checkedAt: NOW, latest: "1.2.0" });
  });

  test("a data folder it cannot write to still gives the answer", async () => {
    const env = freshEnv();
    const locked = join(env.HACOPA_HOME, "locked");
    mkdirSync(locked);
    chmodSync(locked, 0o500);
    const { fetcher } = fake({ [SOURCES.latestJson]: latestJson("1.2.0") });
    const check = await checkForUpdate({ HACOPA_HOME: locked }, options(fetcher));
    expect(check.news?.latest).toBe("1.2.0");
    expect(existsSync(join(locked, "update-check.json"))).toBe(false);
    chmodSync(locked, 0o700);
  });
});

test("any value of HACOPA_NO_UPDATE_CHECK turns the check off; empty does not", () => {
  expect(updateCheckOffByEnv({})).toBe(false);
  expect(updateCheckOffByEnv({ HACOPA_NO_UPDATE_CHECK: "" })).toBe(false);
  expect(updateCheckOffByEnv({ HACOPA_NO_UPDATE_CHECK: "1" })).toBe(true);
  expect(updateCheckOffByEnv({ HACOPA_NO_UPDATE_CHECK: "0" })).toBe(true);
});

test("with the real fetch, a redirect is read, not followed", async () => {
  const seen: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      const path = new URL(request.url).pathname;
      seen.push(`${request.method} ${path} ${request.headers.get("user-agent")}`);
      if (path === "/latest") {
        return new Response(null, {
          status: 302,
          headers: { location: "https://code.test/releases/tag/v3.0.0" },
        });
      }
      return new Response("down", { status: 503 });
    },
  });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const check = await checkForUpdate(freshEnv(), {
      current: "1.0.0",
      now: NOW,
      executable: BREW,
      sources: { latestJson: `${base}/latest.json`, latestRelease: `${base}/latest` },
    });
    expect(check.news?.latest).toBe("3.0.0");
    expect(seen).toEqual(["GET /latest.json hacopa", "HEAD /latest hacopa"]);
  } finally {
    server.stop(true);
  }
});
