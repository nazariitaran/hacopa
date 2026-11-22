#!/usr/bin/env bun
// Usage: bun scripts/check-pins.ts [package folder]
import { join, resolve } from "node:path";

export const BUN_VERSION = "1.4.4";
export const BANNED_PACKAGES = ["ws", "react-devtools-core"] as const;

const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "optionalDependencies"] as const;
const EXACT_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

export interface PinInput {
  pkg: Record<string, unknown>;
  bunVersion: string;
  installed: readonly string[];
}

export function findPinProblems({ pkg, bunVersion, installed }: PinInput): string[] {
  const problems: string[] = [];

  for (const field of DEPENDENCY_FIELDS) {
    const deps = pkg[field];
    if (deps === undefined) continue;
    if (typeof deps !== "object" || deps === null) {
      problems.push(`${field} is not an object`);
      continue;
    }
    for (const [name, version] of Object.entries(deps)) {
      if (typeof version !== "string" || !EXACT_VERSION.test(version)) {
        problems.push(`${field}.${name} is ${JSON.stringify(version)}, not an exact version`);
      }
    }
  }

  const trusted = pkg.trustedDependencies;
  if (trusted !== undefined && !(Array.isArray(trusted) && trusted.length === 0)) {
    problems.push(`trustedDependencies must be empty, found ${JSON.stringify(trusted)}`);
  }

  if (pkg.packageManager !== `bun@${BUN_VERSION}`) {
    problems.push(
      `packageManager is ${JSON.stringify(pkg.packageManager)}, not "bun@${BUN_VERSION}"`,
    );
  }

  if (bunVersion !== BUN_VERSION) {
    problems.push(`Bun is ${bunVersion}, not ${BUN_VERSION}`);
  }

  for (const name of BANNED_PACKAGES) {
    if (installed.includes(name)) {
      problems.push(`${name} is installed; it serves React DevTools, which opens a WebSocket`);
    }
  }

  return problems;
}

const INSTALLED_MANIFEST = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/@][^/]*)\/package\.json$/;

export async function listInstalled(folder: string): Promise<string[]> {
  const names = new Set<string>();
  const glob = new Bun.Glob("node_modules/**/package.json");
  for await (const path of glob.scan({ cwd: folder, dot: true, onlyFiles: true })) {
    const name = INSTALLED_MANIFEST.exec(path)?.[1];
    if (name !== undefined) names.add(name);
  }
  return [...names];
}

if (import.meta.main) {
  const folder = resolve(process.argv[2] ?? ".");
  const pkg = await Bun.file(join(folder, "package.json")).json();
  const problems = findPinProblems({
    pkg,
    bunVersion: Bun.version,
    installed: await listInstalled(folder),
  });
  if (problems.length > 0) {
    for (const problem of problems) console.error(`check-pins: ${problem}`);
    process.exit(1);
  }
  console.log("check-pins: ok");
}
