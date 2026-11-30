import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { isProjectId } from "../../src/core/ids.ts";
import { handleFor, type ProjectHandle, storeOf } from "../../src/service/handle.ts";
import type { Store } from "../../src/store/store.ts";

function fakeStore(): { store: Store; closed: () => number } {
  let closeCalls = 0;
  const store = {
    close: async () => {
      closeCalls++;
    },
  } as unknown as Store;
  return { store, closed: () => closeCalls };
}

function projectId() {
  const id = Bun.randomUUIDv7();
  if (!isProjectId(id)) throw new Error("expected a project id");
  return id;
}

describe("project handles", () => {
  test("handleFor returns a frozen handle bound to its store and delegates close", async () => {
    const id = projectId();
    const { store, closed } = fakeStore();
    const handle = handleFor(id, "demo", store);

    expect(Object.isFrozen(handle)).toBe(true);
    expect(handle.id).toBe(id);
    expect(handle.name).toBe("demo");
    expect(storeOf(handle)).toBe(store);

    expect(closed()).toBe(0);
    await handle.close();
    expect(closed()).toBe(1);
  });

  test("storeOf refuses an unopened or forged handle with unexpected", () => {
    const forged: ProjectHandle = {
      id: projectId(),
      name: "forged",
      close: async () => {},
    };
    let caught: unknown;
    try {
      storeOf(forged);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(HacopaError);
    expect((caught as HacopaError).code).toBe("unexpected");
    expect((caught as HacopaError).message).toContain(forged.id);
  });
});
