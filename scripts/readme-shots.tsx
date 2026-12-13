// Takes the README's screenshots into assets/readme/, as scripts/site-shots.tsx does the site's.
// The hero's lower pane holds what its commands really print, and the TUI above it is refreshed
// after they run. They change the project, so every run takes every shot, the hero first. macOS
// only; needs jq.
// Usage: bun scripts/readme-shots.tsx
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { HACOPA } from "../src/core/themes/hacopa.ts";
import { makeSampleProject } from "./readme-shots/project.ts";
import { openSession, type Session } from "./site-shots/capture.tsx";
import { ownHome } from "./site-shots/home.ts";
import { type Cell, type Grid, gridOf, paint } from "./site-shots/paint.ts";
import { hacopa } from "./site-shots/project.ts";

const MAIN = join(import.meta.dir, "../src/main.ts");
const OUT = join(import.meta.dir, "../assets/readme");

function hexToInts(hex: string): number[] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255, 255];
}

const BACKGROUND = hexToInts(HACOPA.colours.background);
const TEXT = hexToInts(HACOPA.colours.text);
const MUTED = hexToInts(HACOPA.colours.mutedText);
const BORDER = hexToInts(HACOPA.colours.border);

const AGENT_COMMANDS: readonly string[] = [
  "hacopa ticket list --assignee claude --category started",
  "etag=$(hacopa ticket show 8 --json | jq -r .etag)",
  `hacopa ticket update 8 --status Done --if-match "$etag" --json | jq -c '{id, status, etag}'`,
  `hacopa plan show 'Beta launch' --json | jq -c '[.layout.nodes[] | select(.readiness == "ready" and (.outside | not)) | .ticket]'`,
  `hacopa ticket update 15 --status 'In progress' --json | jq -c '{id, title, status}'`,
  `hacopa ticket comment add 15 --author claude --body 'Starting with the systemd unit.' --json | jq -c '{id}'`,
];

interface TerminalLine {
  readonly prompt: boolean;
  readonly text: string;
}

/** Runs the commands in one shell, so a variable set by one reaches the next. */
function runAgent(cwd: string, env: Record<string, string | undefined>): TerminalLine[] {
  const script = [
    "set -euo pipefail",
    `hacopa() { "${process.execPath}" "${MAIN}" "$@"; }`,
    ...AGENT_COMMANDS.flatMap((command, index) => [`printf '\\001%s\\n' ${index}`, command]),
  ].join("\n");
  const run = Bun.spawnSync(["bash", "-c", script], { cwd, env: { ...env, NO_COLOR: "1" } });
  if (run.exitCode !== 0) throw new Error(`the agent's commands failed: ${run.stderr}`);
  const lines = run.stdout
    .toString()
    .split("\n")
    .filter((line) => line !== "")
    .map((line): TerminalLine => {
      if (!line.startsWith("\u0001")) return { prompt: false, text: line };
      return { prompt: true, text: AGENT_COMMANDS[Number(line.slice(1))] ?? "" };
    });
  return [...lines, { prompt: true, text: "" }];
}

function cells(text: string, fg: readonly number[], cols: number): Cell[] {
  return Array.from(text.padEnd(cols), (char) => ({
    text: char,
    fg,
    bg: BACKGROUND,
    attributes: 0,
    width: 1,
  }));
}

/** The lines as a terminal draws them, one too long for the width going on below. */
function agentPane(lines: readonly TerminalLine[], cols: number): Cell[][] {
  const rows = lines.flatMap(({ prompt, text }) => {
    const mark = prompt ? " agent $ " : " ";
    const all = [...cells(mark, MUTED, mark.length), ...cells(text, TEXT, text.length)];
    const wrapped: Cell[][] = [];
    for (let from = 0; from < all.length; from += cols) {
      const row = all.slice(from, from + cols);
      wrapped.push([...row, ...cells("", TEXT, cols - row.length)]);
    }
    return wrapped;
  });
  return [cells("─".repeat(cols), BORDER, cols), cells("", TEXT, cols), ...rows];
}

/** Clicks the first place on the screen that shows the text. */
async function click(session: Session, text: string): Promise<void> {
  const lines = gridOf(session.capture()).map((row) =>
    row.map((cell) => cell.text || " ").join(""),
  );
  const y = lines.findIndex((line) => line.includes(text));
  if (y < 0) throw new Error(`nothing on the screen shows ${text}`);
  await session.setup.mockMouse.click(lines[y]?.indexOf(text) ?? 0, y);
  await session.settle();
}

// A home folder of its own keeps the real agents' skills folders out of the shots, and the data
// folder inside it shows as ~/.hacopa.
const userHome = await ownHome();
const home = join(userHome, ".hacopa");
const cwd = join(userHome, "beacon");
mkdirSync(cwd);
const env = { ...process.env, HACOPA_HOME: home };

async function shot(
  name: string,
  size: { cols: number; rows: number },
  show: (session: Session) => Promise<Grid | undefined>,
): Promise<void> {
  const session = await openSession(cwd, env, size);
  try {
    const grid = (await show(session)) ?? gridOf(session.capture());
    const out = join(OUT, `${name}.png`);
    await paint(grid, { title: "beacon — hacopa", background: BACKGROUND }, out);
    console.log(out);
  } finally {
    await session.close();
  }
}

function pageId(session: Session, name: string): number {
  const page = session.app.getState().project?.pages.find((one) => one.name === name);
  if (page === undefined) throw new Error(`no page ${name}`);
  return page.id;
}

mkdirSync(OUT, { recursive: true });
makeSampleProject(cwd, home);
hacopa(cwd, home, ["settings", "set", "theme", HACOPA.name, "--scope", "user"]);
hacopa(cwd, home, ["settings", "set", "name", "maya", "--scope", "user"]);

await shot("hero", { cols: 128, rows: 28 }, async (session) => {
  const { app } = session;
  app.actions.showPage("tickets");
  app.actions.showTicketsView("table");
  await session.settle();
  const lines = runAgent(cwd, env);
  await app.actions.refresh();
  app.actions.selectTicket(15);
  await session.settle();
  return [...gridOf(session.capture()), ...agentPane(lines, 128)];
});

await shot("board", { cols: 128, rows: 36 }, async (session) => {
  session.app.actions.showPage("tickets");
  session.app.actions.showTicketsView("board");
  session.app.actions.selectTicket(10);
  await session.settle();
  return undefined;
});

await shot("ticket", { cols: 128, rows: 36 }, async (session) => {
  session.app.actions.showPage("tickets");
  session.app.actions.pushTicket(4);
  await session.settle();
  return undefined;
});

await shot("docs", { cols: 128, rows: 44 }, async (session) => {
  session.app.actions.showPage("docs");
  session.app.actions.selectDoc({ kind: "page", id: pageId(session, "Overview") });
  await session.settle();
  return undefined;
});

await shot("comments", { cols: 144, rows: 36 }, async (session) => {
  session.app.actions.showPage("docs");
  session.app.actions.selectDoc({ kind: "page", id: pageId(session, "Check runner") });
  await session.settle();
  session.setup.mockInput.pressTab();
  await session.settle();
  session.setup.mockInput.pressKey("]");
  await session.settle();
  return undefined;
});

await shot("plan", { cols: 160, rows: 31 }, async (session) => {
  const plan = session.app.getState().project?.plans[0];
  if (plan === undefined) throw new Error("no plan");
  session.app.actions.showPage("plans");
  session.app.actions.pushPlan(plan.id);
  await session.settle();
  await click(session, "#13 ");
  return undefined;
});

await shot("table", { cols: 128, rows: 32 }, async (session) => {
  session.app.actions.showPage("tickets");
  session.app.actions.showTicketsView("table");
  session.app.actions.selectTicket(5);
  await session.settle();
  return undefined;
});

await shot("milestones", { cols: 128, rows: 14 }, async (session) => {
  session.app.actions.showPage("milestones");
  await session.settle();
  return undefined;
});

await shot("milestone", { cols: 128, rows: 22 }, async (session) => {
  const milestone = session.app.getState().project?.milestones[0];
  if (milestone === undefined) throw new Error("no milestone");
  session.app.actions.showPage("milestones");
  session.app.actions.pushMilestone(milestone.id);
  await session.settle();
  return undefined;
});

await shot("inbox", { cols: 128, rows: 14 }, async (session) => {
  session.app.actions.showPage("inbox");
  await session.settle();
  return undefined;
});

await shot("settings", { cols: 128, rows: 26 }, async (session) => {
  session.app.actions.showPage("tickets");
  session.app.actions.pushScreen("settings");
  await session.settle();
  for (let step = 0; step < 2; step++) {
    session.setup.mockInput.pressArrow("down");
    await session.settle();
  }
  return undefined;
});

await shot("palette", { cols: 128, rows: 32 }, async (session) => {
  session.app.actions.showPage("tickets");
  await session.settle();
  session.setup.mockInput.pressKey("k", { ctrl: true });
  await session.settle();
  await session.setup.mockInput.typeText("beta");
  await session.settle();
  return undefined;
});
process.exit(0);
