import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Made-up diagrams of each kind drawn, as a page would hold them. */
export const SAMPLE_NAMES = ["flowchart", "state", "c4", "sequence"] as const;
export type SampleName = (typeof SAMPLE_NAMES)[number];

export const SAMPLES: { readonly [K in SampleName]: string } = {
  flowchart: read("flowchart"),
  state: read("state"),
  c4: read("c4"),
  sequence: read("sequence"),
};

function read(name: SampleName): string {
  return readFileSync(join(import.meta.dir, `${name}.mmd`), "utf8");
}
