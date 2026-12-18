import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../src/core/icons.ts";
import { parsePage } from "../../../src/core/markdown/segments.ts";
import { layoutPage } from "../../../src/tui/widgets/markdown/layout.ts";
import { SAMPLE_NAMES, SAMPLES } from "../../../tests/fixtures/diagrams/samples.ts";
import { expectWithinBudgets, timesOf } from "../../budget.ts";

const COLD_MS = 60;
const OTHER_WIDTH_MS = 4;

/** A page with every sample, each fence tagged so that no other page's cache holds it. */
function samplesPage(tag: number): string {
  return SAMPLE_NAMES.map(
    (name) => `## ${name}\n\n\`\`\`mermaid\n${SAMPLES[name]}\n%% ${tag}\n\`\`\``,
  ).join("\n\n");
}

const layout = (page: ReturnType<typeof parsePage>, width: number) =>
  layoutPage(page, { width, icons: ICONS.unicode, data: { openDiagram: () => {} } });

describe("laying out a page with the sample diagrams", () => {
  test("at 120 columns, and again at another width", () => {
    let tag = 0;
    const cold = timesOf(() => layout(parsePage(samplesPage(tag++)), 120), 31, 3);

    const page = parsePage(samplesPage(-1));
    const captions = layout(page, 120).stops.filter((stop) => stop.clickOnly !== true);
    expect(captions).toHaveLength(SAMPLE_NAMES.length);
    let run = 0;
    // Each run a width the last did not draw at, so every picture is drawn again from its scene.
    const other = timesOf(() => layout(page, run++ % 2 === 0 ? 80 : 100), 31, 3);

    expectWithinBudgets([
      { what: "the samples at 120 columns", times: cold, budgetMs: COLD_MS },
      { what: "the same page at another width", times: other, budgetMs: OTHER_WIDTH_MS },
    ]);
  });
});
