// A child process for the registry tests. It reads HACOPA_HOME from its environment.
import { existsSync, writeFileSync } from "node:fs";
import { HacopaError } from "../../src/core/errors.ts";
import { isProjectId } from "../../src/core/ids.ts";
import { addProject, lockRegistry, readRegistry } from "../../src/store/registry.ts";

const [mode, ...args] = process.argv.slice(2);

function waitFor(file: string): void {
  while (!existsSync(file)) Bun.sleepSync(1);
}

function report(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

switch (mode) {
  case "add": {
    const [name = "", folder = "", ready = "", go = "", timeout = ""] = args;
    if (ready !== "") writeFileSync(ready, "");
    if (go !== "") waitFor(go);
    try {
      const options = timeout === "" ? {} : { lockTimeoutMs: Number(timeout) };
      const id = Bun.randomUUIDv7();
      if (!isProjectId(id)) throw new Error("a new project id is malformed");
      addProject({ id, name, folders: [folder] }, options);
      report({ ok: true });
    } catch (error) {
      if (!(error instanceof HacopaError)) throw error;
      report({ ok: false, code: error.code, message: error.message });
      process.exitCode = 1;
    }
    break;
  }
  case "read-loop": {
    const [stop = ""] = args;
    let reads = 0;
    let failures = 0;
    let most = 0;
    const readOnce = () => {
      try {
        most = Math.max(most, readRegistry().projects.length);
      } catch {
        failures++;
      }
      reads++;
    };
    while (!existsSync(stop)) readOnce();
    // One final read after the writers have exited so `most` observes the final state.
    readOnce();
    report({ reads, failures, most });
    break;
  }
  case "hold": {
    const lock = lockRegistry();
    report({ held: true });
    await Bun.sleep(60_000);
    lock.release();
    break;
  }
  case "die-holding": {
    lockRegistry();
    process.kill(process.pid, "SIGKILL");
    break;
  }
  default:
    throw new Error(`unknown mode ${mode}`);
}
