import { realpathSync } from "node:fs";
import pkg from "../../package.json" with { type: "json" };
import { isCompiledBinary, UPDATE_SOURCES, type UpdateSources } from "../core/update-check.ts";
import type { Logger } from "../log/logger.ts";
import { checkForUpdate, type Fetcher, updateCheckOffByEnv } from "../service/update-check.ts";
import type { AppStore } from "./state/app-state.ts";

type Env = Readonly<Record<string, string | undefined>>;

export interface UpdateCheckDeps {
  /** Only a built binary checks: one run from the source is a checkout, updated with git. */
  readonly compiled?: boolean;
  readonly current?: string;
  readonly executable?: string;
  readonly now?: number;
  readonly fetcher?: Fetcher;
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|\[::1\]|localhost)(:\d+)?\//;

/**
 * The sources `HACOPA_TEST_UPDATE_SOURCES` names, `<latest.json URL> <latest release URL>`, so the
 * binary's smoke test points the check at a server of its own. Only this machine's URLs are taken,
 * so an inherited variable cannot send the request anywhere else.
 */
function sourcesOf(env: Env): UpdateSources {
  const urls = (env.HACOPA_TEST_UPDATE_SOURCES ?? "").trim().split(/\s+/);
  const [latestJson, latestRelease] = urls;
  if (urls.length !== 2 || latestJson === undefined || latestRelease === undefined) {
    return UPDATE_SOURCES;
  }
  if (!LOOPBACK.test(latestJson) || !LOOPBACK.test(latestRelease)) return UPDATE_SOURCES;
  return { latestJson, latestRelease };
}

/**
 * Runs the update check once, after start-up, and shows a newer release. Turned off by the user
 * setting or `HACOPA_NO_UPDATE_CHECK`; never throws.
 */
export async function checkForUpdateAtStart(
  app: AppStore,
  env: Env,
  log: Logger,
  deps: UpdateCheckDeps = {},
): Promise<void> {
  try {
    if (!(deps.compiled ?? isCompiledBinary(Bun.main))) return;
    if (!app.getState().user.updateCheck || updateCheckOffByEnv(env)) return;
    const check = await checkForUpdate(env, {
      current: deps.current ?? pkg.version,
      now: deps.now ?? Date.now(),
      executable: deps.executable ?? realPath(process.execPath),
      sources: sourcesOf(env),
      ...(deps.fetcher === undefined ? {} : { fetcher: deps.fetcher }),
    });
    log.info("update.check", {
      requested: check.requested,
      answered: check.answered,
      newer: check.news !== null,
    });
    if (check.news !== null) app.actions.showUpdate(check.news);
  } catch (error) {
    log.logError("update.check", error);
  }
}
