import { afterAll, describe, expect, test } from "bun:test";
import { OptimizedBuffer, ResourceContext } from "@opentui/core";
import { ICONS } from "../../../src/core/icons.ts";
import { cellGeometry } from "../../../src/core/plan/geometry.ts";
import { LANE_KINDS } from "../../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../../src/core/plan/layout.ts";
import { planPicture } from "../../../src/core/plan/picture.ts";
import { edgeCells, routeEdges } from "../../../src/core/plan/routing.ts";
import { traceOf } from "../../../src/core/plan/trace.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import { copyPicture } from "../../../src/tui/widgets/canvas.tsx";
import { PLAN_BIG } from "../../fixtures/plans.ts";

// Other processes may share the machine, so a miss is measured once more before it fails.

function median(run: () => unknown, runs: number, warmUps: number): number {
  for (let i = 0; i < warmUps; i++) run();
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    run();
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return times[times.length >> 1] ?? Number.NaN;
}

const context = new ResourceContext({ objectCapacity: 4, renderCellsMax: 200 * 50 });
const buffer = OptimizedBuffer.create(200, 50, "unicode", { owner: context });
afterAll(() => {
  buffer.destroy();
  context.destroy();
});

describe("painting the fixture plan", () => {
  test("into a 200 by 50 picture, copied to a buffer, takes a median under 8 ms", () => {
    const graph = layoutPlan({ tickets: PLAN_BIG, outside: new Map(), lanes: LANE_KINDS.assignee });
    const geometry = cellGeometry(graph, "normal");
    const origin = PLAN_BIG.find((ticket) => ticket.title === "Onboarding screens")?.id ?? 0;
    const trace = traceOf(graph, origin);
    const edges = edgeCells(routeEdges(graph, geometry), trace);
    const paint = () =>
      copyPicture(
        buffer,
        planPicture({
          graph,
          geometry,
          edges,
          trace,
          selected: origin,
          icons: ICONS.unicode,
          width: 200,
          height: 50,
          left: 40,
          top: 10,
        }),
        DARK.colours,
      );
    const measure = () => median(paint, 100, 10);
    let ms = measure();
    if (ms >= 8) ms = Math.min(ms, measure());
    console.log(`plan picture and copy 200x50: median ${ms.toFixed(2)} ms over 100 runs`);
    expect(ms).toBeLessThan(8);
  });
});
