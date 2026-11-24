import { afterEach, describe, expect, test } from "bun:test";
import { footerOf } from "../commands/harness.tsx";
import { mountPerTest } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { docsProject, mountDocs } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const FOOTERS: Record<80 | 120, string> = {
  80: "↑↓←→ Move  n New  ⇧n Folder  r Rename  m Move  del Delete  enter Open  ? Help",
  120: "↑↓←→ Move  n New  ⇧n Folder  r Rename  m Move  del Delete  enter Open  tab Switch  ? Help  ctrl+k Commands  q Quit",
};

const SAMPLE = { folders: ["Guides"], pages: [{ name: "Setup", folder: "Guides", body: "Body" }] };

describe("the Docs page's footer", () => {
  for (const width of [80, 120] as const) {
    test(`at ${width} columns: the moves as one hint, then the tree's commands and the global keys`, async () => {
      const loaded = await docsProject(SAMPLE);
      const { setup } = await mountDocs(mount, loaded, { width });
      expect(footerOf(setup.captureCharFrame())).toBe(FOOTERS[width]);
    });
  }

  test("shows only what can act: no rename, move, delete or open with no row", async () => {
    const loaded = await docsProject();
    const { setup } = await mountDocs(mount, loaded, { width: 80 });
    expect(footerOf(setup.captureCharFrame())).toBe(
      "↑↓←→ Move  n New  ⇧n Folder  tab Switch  ? Help  ctrl+k Commands  q Quit",
    );
  });

  test("with the page beside the tree focused, the moves scroll it and enter is gone", async () => {
    const loaded = await docsProject(SAMPLE);
    const { setup, tab } = await mountDocs(mount, loaded, { width: 120 });
    await tab();
    expect(footerOf(setup.captureCharFrame())).toStartWith(
      "↑↓ Move  n New  ⇧n Folder  r Rename  m Move  del Delete  tab Switch",
    );
  });

  test("on a narrow page there is no switch, since no page is beside the tree", async () => {
    const loaded = await docsProject(SAMPLE);
    const { setup, arrow } = await mountDocs(mount, loaded, { width: 71 });
    await arrow("down");
    expect(footerOf(setup.captureCharFrame())).toBe(
      "↑↓←→ Move  n New  ⇧n Folder  r Rename  m Move  del Delete  ? Help",
    );
  });
});
