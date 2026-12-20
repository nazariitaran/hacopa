import { describe, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isProjectId, type ProjectId } from "../../src/core/ids.ts";
import {
  addFolder,
  addProject,
  canonicalFolder,
  lockRegistry,
  projectByFolder,
  projectByName,
  type Registry,
  readRegistry,
  renameProject,
  withProject,
} from "../../src/store/registry.ts";
import { catchHacopaError } from "../hacopa-error.ts";

function setup() {
  const base = process.env.HACOPA_HOME ?? "";
  const home = mkdtempSync(join(base, "case-"));
  const env = { HACOPA_HOME: join(home, "data") };
  const folder = (name: string) => {
    const path = join(home, "work", name);
    mkdirSync(path, { recursive: true });
    return path;
  };
  return { env, options: { env }, file: join(env.HACOPA_HOME, "registry.json"), folder };
}

const id = (): ProjectId => {
  const made = Bun.randomUUIDv7();
  if (!isProjectId(made)) throw new Error("a new project id is malformed");
  return made;
};

describe("reading", () => {
  test("a missing file is an empty registry", () => {
    const { options } = setup();
    expect(readRegistry(options)).toEqual({ projects: [] });
  });

  test("the file is versioned JSON with a 2-space indent", () => {
    const { options, file, folder } = setup();
    const projectId = id();
    const path = folder("a");
    addProject({ id: projectId, name: "demo", folders: [path] }, options);
    const expected = {
      version: 1,
      projects: [{ id: projectId, name: "demo", folders: [path] }],
    };
    expect(readFileSync(file, "utf8")).toBe(`${JSON.stringify(expected, null, 2)}\n`);
  });

  test("a file that is not JSON is an error naming the file, and is never replaced", () => {
    const { options, file, folder, env } = setup();
    mkdirSync(env.HACOPA_HOME, { recursive: true });
    writeFileSync(file, '{"version": 1, "projects": [');
    const error = catchHacopaError(() => readRegistry(options));
    expect(error.code).toBe("validation");
    expect(error.message).toContain(file);
    expect(error.details).toEqual({ rule: "registry-file", file });
    const add = catchHacopaError(() =>
      addProject({ id: id(), name: "x", folders: [folder("a")] }, options),
    );
    expect(add.code).toBe("validation");
    expect(readFileSync(file, "utf8")).toBe('{"version": 1, "projects": [');
  });

  const p = (over: Record<string, unknown> = {}) => ({
    id: "0198a6b2-5c3d-7e4f-8a1b-2c3d4e5f6a7b",
    name: "demo",
    folders: ["/a"],
    ...over,
  });
  const badShapes: [string, unknown][] = [
    ["an empty file", ""],
    ["a list", []],
    ["no version", { projects: [] }],
    ["a string version", { version: "1", projects: [] }],
    ["an unknown top-level key", { version: 1, projects: [], extra: true }],
    ["projects that are not a list", { version: 1, projects: {} }],
    ["a bad project id", { version: 1, projects: [p({ id: "x" })] }],
    ["an empty name", { version: 1, projects: [p({ name: "" })] }],
    ["a relative folder", { version: 1, projects: [p({ folders: ["a"] })] }],
    ["an unknown project key", { version: 1, projects: [p({ extra: 1 })] }],
    [
      "two names that differ only in case",
      { version: 1, projects: [p(), p({ id: id(), name: "DEMO", folders: ["/b"] })] },
    ],
    ["a folder in two projects", { version: 1, projects: [p(), p({ id: id(), name: "b" })] }],
    ["an id twice", { version: 1, projects: [p(), p({ name: "b", folders: ["/b"] })] }],
  ];
  for (const [name, value] of badShapes) {
    test(`${name} is an error naming the file, and no write happens`, () => {
      const { options, file, folder, env } = setup();
      mkdirSync(env.HACOPA_HOME, { recursive: true });
      const text = typeof value === "string" ? value : JSON.stringify(value);
      writeFileSync(file, text);
      const error = catchHacopaError(() => readRegistry(options));
      expect(error.code).toBe("validation");
      expect(error.message).toContain(file);
      expect(error.details).toEqual({ rule: "registry-file", file });
      catchHacopaError(() =>
        addProject({ id: id(), name: "new", folders: [folder("n")] }, options),
      );
      expect(readFileSync(file, "utf8")).toBe(text);
    });
  }

  test("a newer format version is refused with schema-version", () => {
    const { options, file, env } = setup();
    mkdirSync(env.HACOPA_HOME, { recursive: true });
    writeFileSync(file, '{"version": 2, "projects": []}');
    const error = catchHacopaError(() => readRegistry(options));
    expect(error.code).toBe("schema-version");
    expect(error.message).toContain(file);
    expect(error.message).toContain("version 2");
    expect(error.message).toContain("version 1");
  });
});

describe("adding a project", () => {
  test("stores the id, the name as given and the folders", () => {
    const { options, folder } = setup();
    const projectId = id();
    const a = folder("a");
    const stored = addProject({ id: projectId, name: "My Demo", folders: [a] }, options);
    expect(stored).toEqual({ id: projectId, name: "My Demo", folders: [a] });
    expect(readRegistry(options)).toEqual({ projects: [stored] });
  });

  test("stores folders with symlinks resolved", () => {
    const { options, folder } = setup();
    const real = folder("real");
    const link = join(real, "..", "link");
    symlinkSync(real, link);
    const stored = addProject({ id: id(), name: "demo", folders: [link] }, options);
    expect(stored.folders).toEqual([real]);
    expect(projectByFolder(readRegistry(options), canonicalFolder(link))?.id).toBe(stored.id);
  });

  test("a taken name fails with name-taken, ignoring case, and changes nothing", () => {
    const { options, folder, file } = setup();
    addProject({ id: id(), name: "demo", folders: [folder("a")] }, options);
    const before = readFileSync(file, "utf8");
    for (const name of ["demo", "Demo", "DEMO"]) {
      const error = catchHacopaError(() =>
        addProject({ id: id(), name, folders: [folder("b")] }, options),
      );
      expect(error.code).toBe("name-taken");
      expect(error.details.name).toBe("demo");
    }
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  test("a folder that opens another project fails with project-exists", () => {
    const { options, folder } = setup();
    const first = addProject({ id: id(), name: "a", folders: [folder("a")] }, options);
    const error = catchHacopaError(() =>
      addProject({ id: id(), name: "b", folders: [folder("a")] }, options),
    );
    expect(error.code).toBe("project-exists");
    expect(error.details).toEqual({ id: first.id, name: "a" });
  });

  test("refuses a bad id, a name the core rule refuses, a missing folder and a regular file", () => {
    const { options, folder } = setup();
    const regularFile = join(folder("a"), "not-a-folder");
    writeFileSync(regularFile, "data");
    const cases: [Parameters<typeof addProject>[0], string][] = [
      // A caller outside the type checker can still pass an id of another UUID version.
      [{ id: crypto.randomUUID() as ProjectId, name: "a", folders: [folder("a")] }, "project-id"],
      [{ id: id(), name: "", folders: [folder("a")] }, "project-name"],
      [{ id: id(), name: "  ", folders: [folder("a")] }, "project-name"],
      [{ id: id(), name: "a\tb", folders: [folder("a")] }, "project-name"],
      [{ id: id(), name: "a", folders: [join(folder("a"), "missing")] }, "project-folder"],
      [{ id: id(), name: "a", folders: [regularFile] }, "project-folder"],
    ];
    for (const [project, rule] of cases) {
      const error = catchHacopaError(() => addProject(project, options));
      expect(error.code).toBe("validation");
      expect(error.details).toEqual({ rule });
    }
    expect(readRegistry(options)).toEqual({ projects: [] });
  });

  test("a used id is refused", () => {
    const { options, folder } = setup();
    const projectId = id();
    addProject({ id: projectId, name: "a", folders: [folder("a")] }, options);
    const error = catchHacopaError(() =>
      addProject({ id: projectId, name: "b", folders: [folder("b")] }, options),
    );
    expect(error.code).toBe("unexpected");
  });
});

describe("adding a folder", () => {
  test("adds the canonical folder; a folder the project has is a no-op", () => {
    const { options, folder } = setup();
    const a = folder("a");
    const b = folder("b");
    const project = addProject({ id: id(), name: "demo", folders: [a] }, options);
    expect(addFolder(project.id, join(b, "..", "b"), options).folders).toEqual([a, b]);
    expect(addFolder(project.id, b, options).folders).toEqual([a, b]);
  });

  test("a folder that opens another project fails with project-exists", () => {
    const { options, folder } = setup();
    addProject({ id: id(), name: "a", folders: [folder("a")] }, options);
    const other = addProject({ id: id(), name: "b", folders: [] }, options);
    expect(catchHacopaError(() => addFolder(other.id, folder("a"), options)).code).toBe(
      "project-exists",
    );
  });

  test("an unknown project fails with not-found", () => {
    const { options, folder } = setup();
    expect(catchHacopaError(() => addFolder(id(), folder("a"), options)).code).toBe("not-found");
  });
});

describe("renaming a project", () => {
  test("changes the name and keeps the id and folders", () => {
    const { options, folder } = setup();
    const project = addProject({ id: id(), name: "old", folders: [folder("a")] }, options);
    expect(renameProject(project.id, "new", options)).toEqual({ ...project, name: "new" });
    const registry = readRegistry(options);
    expect(projectByName(registry, "old")).toBeUndefined();
    expect(projectByName(registry, "NEW")?.id).toBe(project.id);
  });

  test("a project may change the case of its own name", () => {
    const { options } = setup();
    const project = addProject({ id: id(), name: "demo", folders: [] }, options);
    expect(renameProject(project.id, "Demo", options).name).toBe("Demo");
  });

  test("a taken name fails with name-taken", () => {
    const { options } = setup();
    addProject({ id: id(), name: "a", folders: [] }, options);
    const b = addProject({ id: id(), name: "b", folders: [] }, options);
    expect(catchHacopaError(() => renameProject(b.id, "A", options)).code).toBe("name-taken");
  });

  test("an unknown project fails with not-found", () => {
    const { options } = setup();
    expect(catchHacopaError(() => renameProject(id(), "a", options)).code).toBe("not-found");
  });
});

describe("writing", () => {
  test("a normal write leaves no temporary file", () => {
    const { options, folder, env } = setup();
    addProject({ id: id(), name: "a", folders: [folder("a")] }, options);
    addProject({ id: id(), name: "b", folders: [folder("b")] }, options);
    expect(readdirSync(env.HACOPA_HOME).sort()).toEqual(["registry.json", "registry.lock"]);
  });

  const failures: [string, "renameSync" | "fsyncSync"][] = [
    ["the rename", "renameSync"],
    ["the fsync", "fsyncSync"],
  ];
  for (const [step, fn] of failures) {
    test(`a write that fails at ${step} leaves the old file and no temporary file`, () => {
      const { options, folder, file, env } = setup();
      addProject({ id: id(), name: "a", folders: [folder("a")] }, options);
      const before = readFileSync(file);
      const spy = spyOn(fs, fn).mockImplementation(() => {
        throw new Error(`${fn} failed`);
      });
      try {
        expect(() => addProject({ id: id(), name: "b", folders: [] }, options)).toThrow(
          `${fn} failed`,
        );
      } finally {
        spy.mockRestore();
      }
      expect(readFileSync(file).equals(before)).toBe(true);
      expect(readdirSync(env.HACOPA_HOME).sort()).toEqual(["registry.json", "registry.lock"]);
      expect(addProject({ id: id(), name: "b", folders: [] }, options).name).toBe("b");
    });
  }

  test.skipIf(process.getuid?.() === 0)(
    "a write refused by the file system leaves the old file",
    () => {
      const { options, folder, file, env } = setup();
      addProject({ id: id(), name: "a", folders: [folder("a")] }, options);
      const before = readFileSync(file);
      chmodSync(env.HACOPA_HOME, 0o555);
      try {
        expect(() => addProject({ id: id(), name: "b", folders: [] }, options)).toThrow();
      } finally {
        chmodSync(env.HACOPA_HOME, 0o755);
      }
      expect(readFileSync(file).equals(before)).toBe(true);
    },
  );

  test("a temporary file left by a crashed writer is ignored, then removed by the next write", () => {
    const { options, folder, env } = setup();
    addProject({ id: id(), name: "a", folders: [folder("a")] }, options);
    const leftover = join(env.HACOPA_HOME, "registry.json.99999.0a1b2c.tmp");
    writeFileSync(leftover, '{"version": 1, "proj');
    expect(readRegistry(options).projects.map((p) => p.name)).toEqual(["a"]);
    addProject({ id: id(), name: "b", folders: [] }, options);
    expect(readdirSync(env.HACOPA_HOME).sort()).toEqual(["registry.json", "registry.lock"]);
  });
});

describe("the lock", () => {
  test("a caller can hold it across a read, async work and a write", async () => {
    const { options, folder } = setup();
    const projectId = id();
    {
      using lock = lockRegistry(options);
      const registry: Registry = lock.read();
      await Bun.sleep(1);
      lock.write(withProject(registry, { id: projectId, name: "a", folders: [folder("a")] }));
    }
    expect(readRegistry(options).projects.map((p) => p.id)).toEqual([projectId]);
  });

  test("is released when the block throws", () => {
    const { options } = setup();
    expect(() => {
      using lock = lockRegistry(options);
      lock.read();
      throw new Error("inside");
    }).toThrow("inside");
    lockRegistry(options).release();
  });

  test("taking it twice in one process is refused", () => {
    const { options } = setup();
    using _lock = lockRegistry(options);
    expect(catchHacopaError(() => lockRegistry(options)).code).toBe("unexpected");
  });

  test("a handle refuses to write an invalid registry", () => {
    const { options, file } = setup();
    using lock = lockRegistry(options);
    const project = { id: id(), name: "a", folders: [] };
    const error = catchHacopaError(() =>
      lock.write({ projects: [project, { ...project, id: id(), name: "A" }] }),
    );
    expect(error.code).toBe("unexpected");
    expect(fs.existsSync(file)).toBe(false);
  });

  test("a released handle cannot write", () => {
    const { options } = setup();
    const lock = lockRegistry(options);
    lock.release();
    expect(catchHacopaError(() => lock.write({ projects: [] })).code).toBe("unexpected");
  });
});
