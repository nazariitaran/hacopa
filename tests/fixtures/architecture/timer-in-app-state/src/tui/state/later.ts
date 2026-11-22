import * as timers from "node:timers/promises";

export function later(): Promise<void> {
  return timers.scheduler.wait(10);
}
