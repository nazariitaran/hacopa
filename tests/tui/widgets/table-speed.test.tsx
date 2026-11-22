import { expect, test } from "bun:test";
import { act, useState } from "react";
import { TABLE_COLUMNS, TABLE_ROWS } from "../../../scripts/widget-gallery.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { Table } from "../../../src/tui/widgets/table.tsx";
import { median } from "../pty.ts";
import { mountPerTest, step } from "../render.ts";
import { inKit } from "./helpers.tsx";

const mount = mountPerTest();

const RUNS = 100;
const FIRST_FRAME_MS = 50;
const CURSOR_MOVE_MS = 16;

let show: (shown: boolean) => void = () => {};

function Shown() {
  const [shown, setShown] = useState(false);
  const [cursor, setCursor] = useState<RowKey | undefined>(undefined);
  show = setShown;
  if (!shown) return null;
  return (
    <box flexDirection="column" flexGrow={1}>
      <Table
        title="Tickets"
        rows={TABLE_ROWS}
        rowKey={(row) => row.id}
        columns={TABLE_COLUMNS}
        sort={{ column: "id", direction: "ascending" }}
        onSortRequest={() => {}}
        cursor={cursor}
        onCursorChange={setCursor}
        focused
      />
    </box>
  );
}

test(`a ${TABLE_ROWS.length}-row table draws its first frame and moves its cursor within budget`, async () => {
  expect(TABLE_ROWS.length).toBe(4000);
  const setup = await mount(inKit(<Shown />), { width: 120, height: 40 });

  const firstFrames: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => show(true));
    await setup.renderOnce();
    firstFrames.push(performance.now() - started);
    expect(setup.captureCharFrame()).toContain("Tickets");
    await step(setup, () => show(false));
  }

  await step(setup, () => show(true));
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    const started = performance.now();
    await act(async () => setup.mockInput.pressArrow("down"));
    await setup.renderOnce();
    moves.push(performance.now() - started);
  }
  expect(setup.captureCharFrame()).toContain(`› ${String(RUNS + 1).padStart(5)}`);

  const report = (values: number[]) =>
    `median ${median(values).toFixed(2)} ms, min ${Math.min(...values).toFixed(2)} ms, max ${Math.max(...values).toFixed(2)} ms`;
  console.log(`first frame over ${RUNS} runs: ${report(firstFrames)}`);
  console.log(`cursor move over ${RUNS} runs: ${report(moves)}`);
  expect(median(firstFrames)).toBeLessThan(FIRST_FRAME_MS);
  expect(median(moves)).toBeLessThan(CURSOR_MOVE_MS);
});
