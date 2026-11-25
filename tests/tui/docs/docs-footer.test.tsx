import { afterEach, describe, expect, test } from "bun:test";
import { footerOf } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { docsProject, mountDocs } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const FOOTERS: Record<60 | 80 | 120, string> = {
  60: "↑↓←→ Move  enter Open  e Edit  n New  ⇧n Folder  ? Help",
  80: "↑↓←→ Move  e Edit  n New  ⇧n Folder  r Rename  m Move  del Delete  ? Help",
  120: "↑↓←→ Move  e Edit  n New  ⇧n Folder  r Rename  m Move  del Delete  enter Open  tab Switch  ? Help  ctrl+k Commands",
};

const SAMPLE = { folders: ["Guides"], pages: [{ name: "Setup", folder: "Guides", body: "Body" }] };

describe("the Docs page's footer", () => {
  for (const width of [60, 80, 120] as const) {
    test(`at ${width} columns: the moves as one hint, then the tree's commands and the global keys`, async () => {
      const loaded = await docsProject(SAMPLE);
      const { setup } = await mountDocs(mount, loaded, { width });
      expect(footerOf(setup.captureCharFrame())).toBe(FOOTERS[width]);
    });
  }

  test("shows only what can act: no move, rename, delete or open with no row", async () => {
    const loaded = await docsProject();
    const { setup } = await mountDocs(mount, loaded, { width: 80 });
    expect(footerOf(setup.captureCharFrame())).toBe(
      "n New  ⇧n Folder  tab Switch  ? Help  ctrl+k Commands  q Quit  , Settings",
    );
  });

  test("with the page beside the tree focused, the moves scroll it and enter is gone", async () => {
    const loaded = await docsProject(SAMPLE);
    const { setup, tab } = await mountDocs(mount, loaded, { width: 120 });
    await tab();
    expect(footerOf(setup.captureCharFrame())).toStartWith(
      "↑↓ Move  v Select  e Edit  n New  ⇧n Folder  r Rename  m Move  del Delete  tab Switch",
    );
  });

  test("on a narrow page there is no switch, since no page is beside the tree", async () => {
    const loaded = await docsProject(SAMPLE);
    const { setup, arrow } = await mountDocs(mount, loaded, { width: 71 });
    await arrow("down");
    expect(footerOf(setup.captureCharFrame())).toBe(
      "↑↓←→ Move  enter Open  e Edit  n New  ⇧n Folder  r Rename  ? Help",
    );
  });

  test("at every width a cell stays blank before the frame's border, and each hint shows whole", async () => {
    const body = "- [ ] Write notes\n- [x] Tag the build";
    const loaded = await docsProject({ pages: [{ name: "Release", body }] });
    const { setup, tab } = await mountDocs(mount, loaded, { width: 130 });
    const footerLine = () => {
      const all = setup.captureCharFrame().split("\n");
      return all[all.findLastIndex((line) => line.startsWith("└")) - 1] ?? "";
    };
    const check = async (widths: readonly number[]) => {
      for (const width of widths) {
        await step(setup, () => setup.renderer.resize(width, 30));
        await step(setup);
        const line = footerLine();
        expect(`${width}: ${line.slice(-2)}`).toBe(`${width}:  │`);
        expect(footerOf(setup.captureCharFrame())).not.toContain("…");
      }
    };
    const wide = Array.from({ length: 59 }, (_, n) => 130 - n);
    await tab();
    expect(footerOf(setup.captureCharFrame())).toContain("enter Act");
    await check(wide);
    await step(setup, () => setup.renderer.resize(130, 30));
    await tab();
    await tab();
    expect(footerOf(setup.captureCharFrame())).toContain("tab Switch");
    await check([...wide, ...Array.from({ length: 42 }, (_, n) => 71 - n)]);
  });
});
