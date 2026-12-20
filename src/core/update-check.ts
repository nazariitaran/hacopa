/** Where the TUI asks for the latest release, in order: the docs site's file, then GitHub's redirect. */
export interface UpdateSources {
  /** Serves `{ "version": "1.2.0" }`. */
  readonly latestJson: string;
  /** Redirects to the latest release's tag page, `…/releases/tag/v1.2.0`. */
  readonly latestRelease: string;
}

export const UPDATE_SOURCES: UpdateSources = {
  latestJson: "https://nazariitaran.github.io/hacopa/latest.json",
  latestRelease: "https://github.com/nazariitaran/hacopa/releases/latest",
};

export const RELEASES_URL = "https://github.com/nazariitaran/hacopa/releases";

/** A check, answered or not, waits this long before the next one. */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

const VERSION = /^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/;

/** `1.2.0` or `v1.2.0` as its three numbers; a prerelease or anything else is undefined. */
export function parseVersion(text: string): readonly [number, number, number] | undefined {
  const match = VERSION.exec(text);
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function plainVersion(text: string): string | undefined {
  const parts = parseVersion(text);
  return parts === undefined ? undefined : parts.join(".");
}

export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (a === undefined || b === undefined) return false;
  for (let i = 0; i < 3; i++) {
    const [x, y] = [a[i] as number, b[i] as number];
    if (x !== y) return x > y;
  }
  return false;
}

export function versionFromLatestJson(body: string): string | undefined {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof value !== "object" || value === null) return undefined;
  const version = (value as { version?: unknown }).version;
  return typeof version === "string" ? plainVersion(version) : undefined;
}

export function versionFromReleaseLocation(location: string | null): string | undefined {
  const tag = location === null ? undefined : /\/releases\/tag\/([^/?#]+)$/.exec(location)?.[1];
  if (tag === undefined) return undefined;
  try {
    return plainVersion(decodeURIComponent(tag));
  } catch {
    return undefined;
  }
}

export interface UpdateCache {
  readonly checkedAt: number;
  readonly latest: string | null;
}

/** Undefined when it is not a cache: that only means checking again. */
export function updateCacheOf(value: unknown): UpdateCache | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { checkedAt, latest } = value as { checkedAt?: unknown; latest?: unknown };
  if (typeof checkedAt !== "number" || !Number.isFinite(checkedAt)) return undefined;
  if (latest !== null && (typeof latest !== "string" || plainVersion(latest) !== latest)) {
    return undefined;
  }
  return { checkedAt, latest };
}

/** No cache, an old one, or one from the future (a clock set back) asks again. */
export function isCheckDue(cache: UpdateCache | undefined, now: number): boolean {
  if (cache === undefined) return true;
  return now < cache.checkedAt || now - cache.checkedAt >= CHECK_INTERVAL_MS;
}

/** `bun build --compile` serves the bundled entry point from this virtual folder. */
export function isCompiledBinary(mainPath: string): boolean {
  return mainPath.startsWith("/$bunfs/") || mainPath.startsWith("B:\\~BUN\\");
}

/** The command that updates this binary, when its install says which; Homebrew's keeps it in a Cellar. */
export function upgradeCommand(executable: string): string | undefined {
  return executable.includes("/Cellar/hacopa/") ? "brew upgrade hacopa" : undefined;
}

export function updateNotice(latest: string, command: string | undefined): string {
  return `hacopa ${latest} is available: ${command ?? RELEASES_URL}`;
}
