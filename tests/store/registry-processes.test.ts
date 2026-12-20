import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HacopaError } from "../../src/core/errors.ts";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import { addProject, readRegistry } from "../../src/store/registry.ts";

const WORKER = join(import.meta.dir, "registry-worker.ts");

function setup() {
  const home = mkdtempSync(join(process.env.HACOPA_HOME ?? "", "processes-"));
  const env = { HACOPA_HOME: join(home, "data") };
  return { home, env, options: { env } };
}

function spawn(env: Record<string, string>, ...args: string[]) {
  return Bun.spawn(["bun", WORKER, ...args], {
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "inherit",
  });
}

async function firstLine(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  let text = "";
  while (!text.includes("\n")) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return text.trim();
}

const id = (): ProjectId => {
  const made = Bun.randomUUIDv7();
  if (!isProjectId(made)) throw new Error("a new project id is malformed");
  return made;
};

describe("several processes", () => {
  test(
    "8 processes add 8 projects at once while a ninth reads in a loop",
    async () => {
      const { home, env, options } = setup();
      const stop = join(home, "stop");
      const go = join(home, "go");
      const reader = spawn(env, "read-loop", stop);
      const writers = Array.from({ length: 8 }, (_, i) => {
        const folder = join(home, "work", `p${i}`);
        mkdirSync(folder, { recursive: true });
        return spawn(env, "add", `project-${i}`, folder, join(home, `ready-${i}`), go);
      });
      while (
        !Array.from({ length: 8 }, (_, i) => existsSync(join(home, `ready-${i}`))).every(Boolean)
      ) {
        await Bun.sleep(1);
      }
      writeFileSync(go, "");
      const codes = await Promise.all(writers.map((w) => w.exited));
      writeFileSync(stop, "");
      const read = JSON.parse(await new Response(reader.stdout).text());
      expect(await reader.exited).toBe(0);

      expect(codes).toEqual(Array(8).fill(0));
      const names = readRegistry(options).projects.map((p) => p.name);
      expect(names.sort()).toEqual(Array.from({ length: 8 }, (_, i) => `project-${i}`));
      expect(read.failures).toBe(0);
      expect(read.reads).toBeGreaterThan(0);
      expect(read.most).toBe(8);
    },
    { timeout: 30_000 },
  );

  test(
    "a lock left by a dead process does not block the next write",
    async () => {
      const { env, options } = setup();
      const dead = spawn(env, "die-holding");
      await dead.exited;
      expect(dead.signalCode).toBe("SIGKILL");
      expect(existsSync(join(env.HACOPA_HOME, "registry.lock"))).toBe(true);

      const started = performance.now();
      addProject({ id: id(), name: "after", folders: [] }, { ...options, lockTimeoutMs: 1000 });
      expect(performance.now() - started).toBeLessThan(1000);
      expect(readRegistry(options).projects.map((p) => p.name)).toEqual(["after"]);
    },
    { timeout: 30_000 },
  );

  test(
    "a lock that stays held gives an error naming the lock file after the wait",
    async () => {
      const { env, options } = setup();
      addProject({ id: id(), name: "before", folders: [] }, options);
      const file = join(env.HACOPA_HOME, "registry.json");
      const content = readFileSync(file, "utf8");
      const holder = spawn(env, "hold");
      try {
        expect(await firstLine(holder.stdout)).toBe('{"held":true}');
        const lockFile = join(env.HACOPA_HOME, "registry.lock");
        const started = performance.now();
        let error: unknown;
        try {
          addProject(
            { id: id(), name: "blocked", folders: [] },
            { ...options, lockTimeoutMs: 300 },
          );
        } catch (caught) {
          error = caught;
        }
        expect(performance.now() - started).toBeGreaterThanOrEqual(300);
        expect(error).toBeInstanceOf(HacopaError);
        const hacopaError = error as HacopaError;
        expect(hacopaError.code).toBe("unexpected");
        expect(hacopaError.message).toContain(lockFile);
        expect(hacopaError.details).toEqual({ file: lockFile });
        expect(readFileSync(file, "utf8")).toBe(content);
      } finally {
        holder.kill("SIGKILL");
        await holder.exited;
      }
      expect(addProject({ id: id(), name: "later", folders: [] }, options).name).toBe("later");
    },
    { timeout: 30_000 },
  );

  test(
    "another process waits while this one holds the lock",
    async () => {
      const { home, env, options } = setup();
      const folder = join(home, "work", "child");
      mkdirSync(folder, { recursive: true });
      const { lockRegistry } = await import("../../src/store/registry.ts");
      const lock = lockRegistry(options);
      const child = spawn(env, "add", "child", folder, "", "", "200");
      const blocked = await new Response(child.stdout).text();
      lock.release();
      expect(await child.exited).toBe(1);
      expect(JSON.parse(blocked).code).toBe("unexpected");

      const retry = spawn(env, "add", "child", folder);
      expect(await retry.exited).toBe(0);
      expect(readRegistry(options).projects.map((p) => p.name)).toEqual(["child"]);
    },
    { timeout: 30_000 },
  );
});
