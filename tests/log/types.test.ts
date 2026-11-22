import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import {
  commandName,
  createLogger,
  type Logger,
  type LoggerOptions,
} from "../../src/log/logger.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

// `tsc` checks this file; each @ts-expect-error fails the type check if the line compiles.
test("the logger takes a project id, never a project name or free text", () => {
  const home = process.env.HACOPA_HOME;
  if (home === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  const logger = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "cli" });
  const projectName: string = "my project";
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new Error("not a project id");

  const takesAnId: Equal<Parameters<Logger["setProject"]>[0], ProjectId | null> = true;
  const optionsHaveNoProject: Equal<Extract<keyof LoggerOptions, `project${string}`>, never> = true;
  expect(takesAnId && optionsHaveNoProject).toBe(true);

  logger.setProject(id);
  logger.info("cli.call", { command: commandName("ticket list"), exitCode: 0 });
  // @ts-expect-error a project name is a plain string
  logger.setProject(projectName);
  // @ts-expect-error a project name cannot go in a field either
  logger.info("cli.call", { projectName });
  // @ts-expect-error a plain string field is refused
  logger.info("cli.call", { command: "ticket list" });
  // @ts-expect-error the reserved keys cannot be overwritten
  logger.info("cli.call", { project: id });
  // @ts-expect-error an event name is written in code, not built from a value
  logger.info(projectName);
  // @ts-expect-error a field holds no object
  logger.info("cli.call", { ticket: { title: "content" } });
  logger.info("tui.exit", { signal: "SIGINT" });
  // @ts-expect-error a signal field holds one of the signals the TUI exits on, not free text
  logger.info("tui.exit", { signal: "SIGUSR1" });
});
