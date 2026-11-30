import type { ProjectId } from "../../src/core/ids.ts";
import { commandName, type Logger, type LoggerOptions } from "../../src/log/logger.ts";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

export type SetProjectTakesAnId = Expect<
  Equal<Parameters<Logger["setProject"]>[0], ProjectId | null>
>;
export type OptionsHaveNoProject = Expect<
  Equal<Extract<keyof LoggerOptions, `project${string}`>, never>
>;

// `tsc --noEmit` checks this file; each @ts-expect-error fails the type check if the line compiles.
export function checkLoggerTypes(logger: Logger, id: ProjectId, projectName: string): void {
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
}
