import { expect, test } from "bun:test";
import { useState } from "react";
import { TABLE_COLUMNS, TABLE_ROWS } from "../../../scripts/widget-gallery.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { Table } from "../../../src/tui/widgets/table.tsx";
import { mountPerTest, step } from "../../../tests/tui/render.ts";
import { inKit } from "../../../tests/tui/widgets/helpers.tsx";
import { expectWithinBudgets, timedFrame } from "../../budget.ts";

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
    firstFrames.push(await timedFrame(setup, () => show(true)));
    expect(setup.captureCharFrame()).toContain("Tickets");
    await step(setup, () => show(false));
  }

  await step(setup, () => show(true));
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const moves: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    moves.push(await timedFrame(setup, () => setup.mockInput.pressArrow("down")));
  }
  expect(setup.captureCharFrame()).toContain(`› ${String(RUNS + 1).padStart(5)}`);

  expectWithinBudgets([
    { what: "table first frame", times: firstFrames, budgetMs: FIRST_FRAME_MS },
    { what: "table cursor move", times: moves, budgetMs: CURSOR_MOVE_MS },
  ]);
});
