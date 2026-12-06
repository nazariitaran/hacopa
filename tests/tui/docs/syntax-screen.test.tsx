import { afterEach, describe, expect, test } from "bun:test";
import { blocksOf, parsePage } from "../../../src/core/markdown/segments.ts";
import SYNTAX_REFERENCE from "../../../src/core/markdown/syntax.md" with { type: "text" };
import { createFolder } from "../../../src/service/folders.ts";
import { createMilestone } from "../../../src/service/milestones.ts";
import { createPage } from "../../../src/service/pages.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { mountDocs } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Joins every valid markdown example in `syntax.md`, covering every block of the reference. */
function everyReferenceBlock(): string {
  const blocks = blocksOf(parsePage(SYNTAX_REFERENCE));
  const parts: string[] = [];
  let skipNext = false;
  for (const block of blocks) {
    if (block.kind === "paragraph") {
      skipNext = /^Mistake \([a-z-]+\):$/.test(block.text.trim());
      continue;
    }
    if (block.kind === "code" && block.fenced && block.lang === "markdown") {
      if (!skipNext) parts.push(block.lines.join("\n"));
      skipNext = false;
    } else {
      skipNext = false;
    }
  }
  return parts.join("\n\n");
}

describe("syntax reference and page checker in the TUI", () => {
  test("a page holding every block of syntax.md draws in the reader with no problem", async () => {
    const body = everyReferenceBlock();
    const loaded = await loadedApp(0, async (handle) => {
      await createMilestone(handle, "Beta");
      for (let i = 1; i <= 12; i++) {
        await createTicket(handle, {
          title: `Ticket ${i}`,
          status: i % 2 === 0 ? "In progress" : "To do",
          tags: ["cli", "docs"],
          assignee: "Ada L",
          milestone: "Beta",
        });
      }
      await createPlan(handle, { name: "Release", include: { milestones: ["Beta"] } });
      await createPage(handle, { name: "Setup", folder: "", body: "# Setup\n" });
      await createFolder(handle, "guides");
      await createPage(handle, { name: "Install", folder: "guides", body: "# Install\n" });
      await createPage(handle, { name: "All blocks", folder: "", body });
    });
    const { setup, arrow } = await mountDocs(mount, loaded, { width: 100, height: 36 });
    // The tree lists guides/Install, which starts selected, before the page All blocks.
    await arrow("down");
    const frame = await until(
      setup,
      () =>
        setup.captureCharFrame().includes("All blocks") &&
        setup.captureCharFrame().includes("Release notes"),
    );
    expect(frame).toContain("All blocks");
    expect(frame).not.toMatch(/\d+ problems?/);
  });

  test("help.syntax opens the syntax reference in a read-only reader and escape closes it", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      await createPage(handle, { name: "Home", folder: "", body: "# Home\n" });
    });
    const { app } = loaded;
    const { setup, press, enter, pressEscape, type } = await mountDocs(mount, loaded, {
      width: 90,
      height: 30,
    });

    // Open command palette, filter for Syntax reference, press enter.
    await press("k", { ctrl: true });
    await type("Syntax reference");
    await enter();
    const frame = await until(setup, () => setup.captureCharFrame().includes("hacopa Page Syntax"));

    expect(frame).toContain("Syntax reference");
    expect(frame).not.toMatch(/\d+ problems?/);
    expect(app.getState().screens.at(-1)?.kind).toBe("syntax");

    await pressEscape();
    await until(setup, () => app.getState().screens.at(-1)?.kind === "docs");
  });

  test("reader and ticket detail count project-aware problems (unknown status, unknown milestone and broken links)", async () => {
    const body =
      "See [[No page]] and [[#999]].\n\n::ticket-list status=Ghost\n\n::progress milestone=Gone\n\n::ticket-table milestone=beta\n";
    const loaded = await loadedApp(0, async (handle) => {
      await createMilestone(handle, "Beta");
      await createTicket(handle, { title: "Check description", description: body });
      await createPage(handle, { name: "Broken", folder: "", body });
    });

    // Docs reader counts all 4 project-aware problems.
    const { setup } = await mountDocs(mount, loaded, { width: 90, height: 24 });
    const docsFrame = await until(setup, () => setup.captureCharFrame().includes("4 problems"));
    expect(docsFrame).toContain("4 problems");

    // Ticket detail counts all 4 project-aware problems in the description.
    await step(setup, () => loaded.app.actions.pushTicket(1));
    const detailFrame = await until(
      setup,
      () =>
        setup.captureCharFrame().includes("Check description") &&
        setup.captureCharFrame().includes("4 problems"),
    );
    expect(detailFrame).toContain("4 problems");
  });
});
