import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshHome, workFolder } from "../workspace.ts";
import { type ErrorRow, expectErrorRow, newProject, ok, type Place, run } from "./project-calls.ts";

async function richProject(): Promise<Place> {
  const place = await newProject();
  ok(await run(["milestone", "create", "Beta", "--date", "2026-12-31", "--json"], place));
  ok(
    await run(
      [
        "ticket",
        "create",
        "--title",
        "Parse flags",
        "--status",
        "Done",
        "--tag",
        "cli",
        "--assignee",
        "ada",
        "--milestone",
        "Beta",
        "--json",
      ],
      place,
    ),
  );
  ok(
    await run(
      [
        "ticket",
        "create",
        "--title",
        "Write docs",
        "--status",
        "In progress",
        "--tag",
        "docs",
        "--assignee",
        "grace",
        "--milestone",
        "Beta",
        "--depends-on",
        "1",
        "--description",
        "-",
        "--json",
      ],
      place,
      [
        "Builds on [[#1]] and [[#999]].",
        "",
        "::: callout tone=warning",
        "Keep examples tested.",
        ":::",
      ].join("\n"),
    ),
  );
  ok(
    await run(
      [
        "ticket",
        "comment",
        "add",
        "2",
        "--author",
        "ada",
        "--body",
        "Checked [[#1]] and self [[#2]] already.",
        "--json",
      ],
      place,
    ),
  );
  ok(
    await run(
      ["plan", "create", "Release", "--lanes", "assignee", "--filter", "id in (1, 2)", "--json"],
      place,
    ),
  );
  ok(await run(["page-folder", "create", "guides", "--json"], place));
  const pageBody = [
    "# Release Guide",
    "",
    "See [[#1]], [[#999]], and [[guides/Guide|this guide]].",
    "",
    "::progress milestone=Beta",
    "",
    "::: tabs",
    "::: tab Tasks",
    "::ticket-list milestone=Beta",
    ":::",
    "::: tab Plan",
    "::plan name=Release",
    ":::",
    ":::",
    "",
    "::: details Notes open=yes",
    "Ready to ship.",
    ":::",
  ].join("\n");
  ok(
    await run(
      ["page", "create", "Guide", "--folder", "guides", "--body", "-", "--json"],
      place,
      pageBody,
    ),
  );
  ok(await run(["page", "create", "Empty", "--json"], place));
  return place;
}

describe("hacopa page export", () => {
  test("exports a page to stdout in human mode and JSON mode, and handles empty pages", async () => {
    const place = await richProject();

    const textRes = await run(["page", "export", "guides/Guide"], place);
    expect({ exitCode: textRes.exitCode, stderr: textRes.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expect(textRes.stdout).toContain("# Release Guide");
    expect(textRes.stdout).toContain("See #1 Parse flags, #999, and this guide.");
    expect(textRes.stdout).toContain("`██████████░░░░░░░░░░` **1 of 2 done (50%)**");
    expect(textRes.stdout).toContain("## Tasks");
    expect(textRes.stdout).toContain("- [x] #1 Parse flags *(Done)* ada");
    expect(textRes.stdout).toContain("## Plan");
    expect(textRes.stdout).toContain("```mermaid");
    expect(textRes.stdout).toContain("t1 --> t2");
    expect(textRes.stdout).toContain("<details open>\n<summary>Notes</summary>");
    expect(textRes.stdout).not.toContain(":::");
    expect(textRes.stdout).not.toContain("::progress");

    const parsed = ok(await run(["page", "export", "1", "--json"], place)) as {
      id: number;
      name: string;
      folder: string | null;
      markdown: string;
    };
    expect(parsed.id).toBe(1);
    expect(parsed.name).toBe("Guide");
    expect(parsed.folder).toBe("guides");
    expect(`${parsed.markdown}\n`).toBe(textRes.stdout);

    const empty = ok(await run(["page", "export", "Empty", "--json"], place)) as {
      markdown: string;
    };
    expect(empty.markdown).toBe("");
  });

  test("writes exported markdown to --output relative to cwd and handles >20 ticket wiki links", async () => {
    const place = await richProject();
    const parsed = ok(
      await run(["page", "export", "guides/Guide", "--output", "guide.md", "--json"], place),
    ) as { path: string; markdown: string };
    expect(parsed.path).toBe(join(place.cwd, "guide.md"));
    expect(readFileSync(parsed.path, "utf8")).toBe(`${parsed.markdown}\n`);

    const human = await run(["page", "export", "1", "--output", "guide2.md"], place);
    expect({ exitCode: human.exitCode, stderr: human.stderr }).toEqual({ exitCode: 0, stderr: "" });
    expect(human.stdout.trim()).toBe("exported page Guide to guide2.md");
    expect(readFileSync(join(place.cwd, "guide2.md"), "utf8")).toBe(`${parsed.markdown}\n`);

    // Exercise the batch listTickets() branch (>20 distinct bare ticket links, no ticket blocks).
    const manyLinks = Array.from({ length: 22 }, (_, i) => `[[#${i + 1}]]`).join(", ");
    ok(await run(["page", "create", "Many", "--body", "-", "--json"], place, manyLinks));
    const many = ok(await run(["page", "export", "Many", "--json"], place)) as { markdown: string };
    expect(many.markdown).toContain("#1 Parse flags");
    expect(many.markdown).toContain("#2 Write docs");
    expect(many.markdown).toContain("#22");
  });

  test("reports command-specific errors cleanly", async () => {
    const place = await richProject();
    const noProject: Place = { home: freshHome(), cwd: workFolder("empty-export") };

    const rows: ErrorRow<"none">[] = [
      {
        name: "missing page",
        argv: () => ["page", "export", "NoSuchPage"],
        code: "not-found",
      },
      {
        name: "blank --output fails before project lookup",
        argv: () => ["page", "export", "1", "--output", "  "],
        code: "usage",
        flag: "--output",
        place: "none",
      },
      {
        name: "null byte in --output fails as usage before project lookup",
        argv: () => ["page", "export", "1", "--output", "bad\0.md"],
        code: "usage",
        flag: "--output",
        place: "none",
      },
      {
        name: "missing output folder",
        argv: () => ["page", "export", "1", "--output", "no-such-dir/out.md"],
        code: "validation",
        rule: "output-path",
      },
      {
        name: "output path is a directory",
        argv: () => ["page", "export", "1", "--output", "."],
        code: "validation",
        rule: "output-path",
      },
    ];

    for (const row of rows) {
      await expectErrorRow(row, row.place === "none" ? noProject : place);
    }
  });
});

describe("hacopa ticket export", () => {
  test("exports a ticket with metadata, description, and comments to stdout and --output", async () => {
    const place = await richProject();

    const textRes = await run(["ticket", "export", "2"], place);
    expect({ exitCode: textRes.exitCode, stderr: textRes.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expect(textRes.stdout).toContain("# #2 Write docs");
    expect(textRes.stdout).toContain("| Status | In progress (started) |");
    expect(textRes.stdout).toContain("| Assignee | grace |");
    expect(textRes.stdout).toContain("| Milestone | Beta |");
    expect(textRes.stdout).toContain("| Depends on | #1 Parse flags |");
    expect(textRes.stdout).toContain("Builds on #1 Parse flags and #999.");
    expect(textRes.stdout).toContain("> [!WARNING]\n> Keep examples tested.");
    expect(textRes.stdout).toContain("## Comments");
    expect(textRes.stdout).toContain("Checked #1 Parse flags and self #2 Write docs already.");

    const parsed = ok(
      await run(["ticket", "export", "Write docs", "--output", "ticket-2.md", "--json"], place),
    ) as {
      id: number;
      title: string;
      path: string;
      markdown: string;
    };
    expect(parsed.id).toBe(2);
    expect(parsed.title).toBe("Write docs");
    expect(parsed.path).toBe(join(place.cwd, "ticket-2.md"));
    expect(readFileSync(parsed.path, "utf8")).toBe(`${parsed.markdown}\n`);

    const humanOut = await run(["ticket", "export", "1", "--output", "ticket-1.md"], place);
    expect({ exitCode: humanOut.exitCode, stderr: humanOut.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expect(humanOut.stdout.trim()).toBe("exported ticket #1 to ticket-1.md");
    expect(readFileSync(join(place.cwd, "ticket-1.md"), "utf8")).toContain("# #1 Parse flags");
  });

  test("reports command-specific errors cleanly", async () => {
    const place = await richProject();
    const noProject: Place = { home: freshHome(), cwd: workFolder("empty-ticket-export") };
    ok(await run(["ticket", "create", "--title", "Write docs", "--json"], place));

    const rows: ErrorRow<"none">[] = [
      {
        name: "missing ticket",
        argv: () => ["ticket", "export", "999"],
        code: "not-found",
      },
      {
        name: "ambiguous ticket title",
        argv: () => ["ticket", "export", "Write docs"],
        code: "validation",
        rule: "ambiguous-title",
      },
      {
        name: "blank --output fails before project lookup",
        argv: () => ["ticket", "export", "1", "--output", ""],
        code: "usage",
        flag: "--output",
        place: "none",
      },
      {
        name: "output path is a directory",
        argv: () => ["ticket", "export", "1", "--output", "."],
        code: "validation",
        rule: "output-path",
      },
    ];

    for (const row of rows) {
      await expectErrorRow(row, row.place === "none" ? noProject : place);
    }
  });
});
