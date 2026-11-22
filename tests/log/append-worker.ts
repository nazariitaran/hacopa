import { createLogger } from "../../src/log/logger.ts";

const [folder, count, time, mirror] = process.argv.slice(2);
if (folder === undefined || count === undefined || time === undefined) {
  throw new Error("usage: append-worker.ts <folder> <count> <time> [mirror]");
}

const now = new Date(time);
const logger = createLogger({
  folder,
  front: "cli",
  mirror: mirror === "mirror",
  clock: () => now,
});
for (let index = 0; index < Number(count); index++) {
  if (index % 10 === 0) logger.logError("test.failed", new Error("a test error"), { index });
  else logger.info("test.append", { index, ok: true });
}
