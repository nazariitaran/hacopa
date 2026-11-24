// Real pages written with an earlier prototype, used by the line checks and the bench page, and
// the torture page, which holds raw control bytes and so is read rather than pasted.
import { join } from "node:path";

export interface Sample {
  readonly name: string;
  readonly text: string;
}

const PAGES = join(import.meta.dir, "pages");

async function read(name: string): Promise<Sample> {
  return { name, text: await Bun.file(join(PAGES, name)).text() };
}

export const SAMPLES: readonly Sample[] = await Promise.all(
  [
    "Rich page syntax.md",
    "Rich page showcase.md",
    "Rollback plan.md",
    "Rich page demo.md",
    "Architecture.md",
    "Bubble sort.md",
    "poc-projecttui report.md",
  ].map(read),
);

export const TORTURE = await Bun.file(join(import.meta.dir, "torture.md")).text();

/** The sample pages, the torture page first. */
export const ALL_PAGES: readonly Sample[] = [{ name: "torture.md", text: TORTURE }, ...SAMPLES];

export function sample(name: string): string {
  const found = SAMPLES.find((s) => s.name === name);
  if (found === undefined) throw new Error(`no sample page ${name}`);
  return found.text;
}
