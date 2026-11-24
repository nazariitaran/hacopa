import { expect, test } from "bun:test";
import {
  BLOCK_SPECS,
  blockSpec,
  MARKDOWN_CONTENT,
} from "../../../src/core/markdown/block-specs.ts";
import { CONTAINER_BLOCKS, ONE_LINE_BLOCKS } from "../../../src/core/markdown/segments.ts";

const KINDS: Record<string, "container" | "one-line"> = {
  ...Object.fromEntries(CONTAINER_BLOCKS.map((name) => [name, "container" as const])),
  ...Object.fromEntries(ONE_LINE_BLOCKS.map((name) => [name, "one-line" as const])),
};

test("each spec names a block the parser reads, once, with the kind the parser gives it", () => {
  const names = BLOCK_SPECS.map((spec) => spec.name);
  expect(new Set(names).size).toBe(names.length);
  for (const spec of BLOCK_SPECS) {
    expect({ name: spec.name, kind: KINDS[spec.name] }).toEqual({
      name: spec.name,
      kind: spec.kind,
    });
    expect(blockSpec(spec.name)).toBe(spec);
  }
  expect(blockSpec("no-such-block")).toBeUndefined();
});

test("a spec's attributes are named once, and a list of values is not empty", () => {
  for (const spec of BLOCK_SPECS) {
    const names = spec.attributes.map((attribute) => attribute.name);
    expect({ block: spec.name, names: [...new Set(names)] }).toEqual({ block: spec.name, names });
    for (const attribute of spec.attributes) {
      if (attribute.values !== undefined) expect(attribute.values.length).toBeGreaterThan(0);
    }
  }
});

test("a container holds markdown or blocks the parser reads; a one-line block holds nothing", () => {
  for (const spec of BLOCK_SPECS) {
    if (spec.kind === "one-line") expect(spec.holds).toBeUndefined();
    for (const name of spec.holds ?? []) {
      expect(name === MARKDOWN_CONTENT || KINDS[name] !== undefined).toBe(true);
    }
  }
});
