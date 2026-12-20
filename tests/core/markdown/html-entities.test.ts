import { describe, expect, test } from "bun:test";
import { decodeHTMLStrict } from "entities";
import { ENTITIES_PATH, entityModule, readEntityList } from "../../../scripts/gen-entities.ts";
import { ENTITIES } from "../../../src/core/markdown/html-entities.ts";
import { entityAt } from "../../../src/core/markdown/scan.ts";

describe("the entity table", () => {
  test("is what scripts/gen-entities.ts writes", async () => {
    expect(await Bun.file(ENTITIES_PATH).text()).toBe(entityModule(await readEntityList()));
  });

  test("holds the 2,125 HTML5 names, each decoding as the entities package decodes it", () => {
    const names = Object.keys(ENTITIES);
    expect(names.length).toBe(2125);
    const wrong = names.filter((name) => decodeHTMLStrict(`&${name};`) !== ENTITIES[name]);
    expect(wrong).toEqual([]);
  });

  test("a named, decimal or hex reference decodes; an unknown name or a bad number does not", () => {
    const decode = (s: string) => entityAt(s, 0)?.text ?? null;
    expect([decode("&copy;"), decode("&#35;"), decode("&#x1F600;"), decode("&#0;")]).toEqual([
      "©",
      "#",
      "😀",
      "�",
    ]);
    expect([decode("&bogus;"), decode("&copy"), decode("&#;"), decode("&#12345678;")]).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });
});
