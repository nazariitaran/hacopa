import { expect, test } from "bun:test";
import { blockSpec } from "../../../../src/core/markdown/block-specs.ts";
import { BLOCK_VIEWS } from "../../../../src/tui/widgets/markdown/views.ts";

test("each block view draws a block that has a spec", () => {
  for (const name of Object.keys(BLOCK_VIEWS)) {
    expect({ name, spec: blockSpec(name) !== undefined }).toEqual({ name, spec: true });
  }
});
