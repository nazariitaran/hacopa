import {
  isCheckDue,
  isNewer,
  UPDATE_SOURCES,
  type UpdateSources,
  upgradeCommand,
  versionFromLatestJson,
  versionFromReleaseLocation,
} from "../core/update-check.ts";
import { readUpdateCache, writeUpdateCache } from "../store/update-cache.ts";

type Env = Readonly<Record<string, string | undefined>>;

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 3000;
/** `latest.json` is a few bytes; a captive portal's page in its place is not read whole. */
const MAX_BODY_BYTES = 4096;

/** A release newer than the running one. */
export interface UpdateNews {
  readonly latest: string;
  /** The command that installs it, when the install says which. */
  readonly command: string | undefined;
}

export interface UpdateCheck {
  /** Set when a newer release is known, from this check or the last one. */
  readonly news: UpdateNews | null;
  /** Whether a request went out; false while the last check is under a day old. */
  readonly requested: boolean;
  /** Whether a source answered with a version. */
  readonly answered: boolean;
}

export interface UpdateCheckOptions {
  readonly current: string;
  readonly now: number;
  /** The running binary's real path, which tells a Homebrew install. */
  readonly executable: string;
  readonly sources?: UpdateSources;
  readonly fetcher?: Fetcher;
}

/** Any value of `HACOPA_NO_UPDATE_CHECK` turns the check off, whatever the setting says. */
export function updateCheckOffByEnv(env: Env): boolean {
  const value = env.HACOPA_NO_UPDATE_CHECK;
  return value !== undefined && value !== "";
}

const REQUEST: RequestInit = { headers: { "user-agent": "hacopa" }, redirect: "manual" };

async function ask(url: string, init: RequestInit, fetcher: Fetcher): Promise<Response> {
  return fetcher(url, { ...REQUEST, ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

/** The body as text, or undefined once it passes `MAX_BODY_BYTES`. */
async function smallBody(response: Response): Promise<string | undefined> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The latest version from the first source that answers; undefined when none does. */
async function latestVersion(
  sources: UpdateSources,
  fetcher: Fetcher,
): Promise<string | undefined> {
  try {
    const response = await ask(sources.latestJson, { method: "GET" }, fetcher);
    if (response.ok) {
      const body = await smallBody(response);
      const version = body === undefined ? undefined : versionFromLatestJson(body);
      if (version !== undefined) return version;
    } else {
      await response.body?.cancel();
    }
  } catch {}
  try {
    const response = await ask(sources.latestRelease, { method: "HEAD" }, fetcher);
    await response.body?.cancel();
    return versionFromReleaseLocation(response.headers.get("location"));
  } catch {
    return undefined;
  }
}

/**
 * Asks for the latest release at most once a day, keeping the answer in `update-check.json`, and
 * says whether it is newer than `current`. A check no source answers also waits a day. It never
 * throws: a cache that cannot be read or written, or a network that is down, only means no news.
 */
export async function checkForUpdate(env: Env, options: UpdateCheckOptions): Promise<UpdateCheck> {
  const cache = readUpdateCache(env);
  let latest = cache?.latest ?? null;
  let requested = false;
  let answered = false;
  if (isCheckDue(cache, options.now)) {
    requested = true;
    const found = await latestVersion(options.sources ?? UPDATE_SOURCES, options.fetcher ?? fetch);
    if (found !== undefined) {
      answered = true;
      latest = found;
    }
    try {
      writeUpdateCache(env, { checkedAt: options.now, latest });
    } catch {}
  }
  const news =
    latest !== null && isNewer(latest, options.current)
      ? { latest, command: upgradeCommand(options.executable) }
      : null;
  return { news, requested, answered };
}
