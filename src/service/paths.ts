import { homedir } from "node:os";
import { sep } from "node:path";

export { dataFolder, logFolder, settingsPath } from "../store/paths.ts";

/** The path with the home folder written `~`, as it is shown to a person. */
export function shortPath(path: string): string {
  const home = homedir();
  if (home === "" || (path !== home && !path.startsWith(home + sep))) return path;
  return `~${path.slice(home.length)}`;
}
