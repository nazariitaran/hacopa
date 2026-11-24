import type { MarkdownStops } from "./runs.ts";

declare module "./runs.ts" {
  interface ReaderData {
    /**
     * Ticks or unticks the task whose box is on `taskLine`, 0-based, in the body on screen as it
     * runs; nothing is written once another body has replaced that one.
     */
    tick(taskLine: number): Promise<unknown>;
  }
}

/**
 * A task item's stop: `enter`, `space` and a click tick it through the reader's data. A read-only
 * reader, or one given nothing to tick with, draws the box and gives no stop.
 */
export const taskStop: NonNullable<MarkdownStops["task"]> = (item, context) => {
  if (context.readOnly || context.data.tick === undefined) return undefined;
  const tick = () => {
    const write = context.data.tick;
    if (write === undefined) return false;
    void write(item.taskLine);
  };
  return { act: tick, toggle: tick, click: tick };
};
