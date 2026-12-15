// Takes the README's and site's app screenshots into assets/readme/, as scripts/site-shots.tsx
// does the site's. Split-pane hero shots run real CLI commands in the lower pane and refresh the
// TUI above them. macOS only; needs jq.
// Usage: bun scripts/readme-shots.tsx [hero-collage]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { HACOPA } from "../src/core/themes/hacopa.ts";
import { makeSampleProject, type SampleProjectOptions } from "./readme-shots/project.ts";
import { openSession, type Session } from "./site-shots/capture.tsx";
import { ownHome } from "./site-shots/home.ts";
import { type Cell, type Grid, gridOf, paint, paintCollage } from "./site-shots/paint.ts";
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
  `hacopa plan trace 'Beta launch' 15 --json | jq -c '{needs, unblocks}'`,
  `hacopa ticket update 15 --status 'In progress' --json | jq -c '{id, title, status}'`,
  `hacopa ticket comment add 15 --author claude --body 'Starting with the systemd unit.' --json | jq -c '{id}'`,
];

const HERO_BOARD_COMMANDS: readonly string[] = [
  "hacopa ticket list --assignee claude --category started",
  "etag=$(hacopa ticket show 8 --json | jq -r .etag)",
  `hacopa ticket update 8 --status Done --if-match "$etag" --json | jq -c '{id, status, etag}'`,
  `hacopa ticket update 15 --status 'In progress' --json | jq -c '{id, title, status}'`,
];

const HERO_COMMENTS_COMMANDS: readonly string[] = [
  `hacopa page-comment list --page 'architecture/Check runner' --status open`,
  `hacopa page-comment reply 1 --author claude --body 'Yes: [[#4]] reads \`retry\` from \`checks.toml\`. Updating once it merges.'`,
  `hacopa page check 'architecture/Check runner' --json`,
];

const HERO_PLAN_COMMANDS: readonly string[] = [
  "hacopa plan list",
  `hacopa plan trace 'Beta launch' 13 --json | jq -c '{origin, needs, unblocks}'`,
  `hacopa ticket comment add 12 --author claude --inbox --body 'Should a maintenance window pause checks, or only alerts?' --json | jq -c '{id, ticketId}'`,
];

interface TerminalLine {
  readonly prompt: boolean;
  readonly text: string;
}

/** Runs the commands in one shell, so a variable set by one reaches the next. */
function runAgent(
  commands: readonly string[],
  cwd: string,
  env: Record<string, string | undefined>,
): TerminalLine[] {
  const script = [
    "set -euo pipefail",
    `hacopa() { "${process.execPath}" "${MAIN}" "$@"; }`,
    ...commands.flatMap((command, index) => [`printf '\\001%s\\n' ${index}`, command]),
  ].join("\n");
  const run = Bun.spawnSync(["bash", "-c", script], { cwd, env: { ...env, NO_COLOR: "1" } });
  if (run.exitCode !== 0) throw new Error(`the agent's commands failed: ${run.stderr}`);
  const lines = run.stdout
    .toString()
    .split("\n")
    .filter((line) => line !== "")
    .map((line): TerminalLine => {
      if (!line.startsWith("\u0001")) return { prompt: false, text: line };
      return { prompt: true, text: commands[Number(line.slice(1))] ?? "" };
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

async function shotIn(
  shotCwd: string,
  shotEnv: Record<string, string | undefined>,
  name: string,
  size: { cols: number; rows: number },
  show: (session: Session) => Promise<Grid | undefined>,
): Promise<void> {
  const session = await openSession(shotCwd, shotEnv, size);
  try {
    const grid = (await show(session)) ?? gridOf(session.capture());
    const out = join(OUT, `${name}.png`);
    await paint(grid, { title: "beacon — hacopa", background: BACKGROUND }, out);
    console.log(out);
  } finally {
    await session.close();
  }
}

async function shot(
  name: string,
  size: { cols: number; rows: number },
  show: (session: Session) => Promise<Grid | undefined>,
): Promise<void> {
  await shotIn(cwd, env, name, size, show);
}

/** Creates an isolated sample project folder + data home for an independent split-pane hero shot. */
function isolatedProject(
  slug: string,
  options: SampleProjectOptions = {},
): { shotCwd: string; shotHome: string; shotEnv: Record<string, string | undefined> } {
  const shotHome = join(userHome, `.hacopa-${slug}`);
  const shotCwd = join(userHome, `beacon-${slug}`);
  mkdirSync(shotCwd);
  makeSampleProject(shotCwd, shotHome, options);
  hacopa(shotCwd, shotHome, ["settings", "set", "theme", HACOPA.name, "--scope", "user"]);
  hacopa(shotCwd, shotHome, ["settings", "set", "name", "maya", "--scope", "user"]);
  return { shotCwd, shotHome, shotEnv: { ...process.env, HACOPA_HOME: shotHome } };
}

function pageId(session: Session, name: string): number {
  const page = session.app.getState().project?.pages.find((one) => one.name === name);
  if (page === undefined) throw new Error(`no page ${name}`);
  return page.id;
}

const heroCollageOnly = process.argv.includes("hero-collage");

mkdirSync(OUT, { recursive: true });

// Three split-pane hero shots for the site's front-page collage (isolated so they never perturb
// the README shots below).
{
  const { shotCwd, shotEnv } = isolatedProject("hero-board");
  await shotIn(shotCwd, shotEnv, "hero-board", { cols: 128, rows: 27 }, async (session) => {
    const { app } = session;
    app.actions.showPage("tickets");
    app.actions.showTicketsView("board");
    app.actions.selectTicket(10);
    await session.settle();
    const lines = runAgent(HERO_BOARD_COMMANDS, shotCwd, shotEnv);
    await app.actions.refresh();
    app.actions.selectTicket(15);
    await session.settle();
    return [...gridOf(session.capture()), ...agentPane(lines, 128)];
  });
}

{
  const { shotCwd, shotEnv } = isolatedProject("hero-comments", { skipThread1Reply: true });
  await shotIn(shotCwd, shotEnv, "hero-comments", { cols: 144, rows: 27 }, async (session) => {
    const { app } = session;
    app.actions.showPage("docs");
    app.actions.selectDoc({ kind: "page", id: pageId(session, "Check runner") });
    await session.settle();
    session.setup.mockInput.pressTab();
    await session.settle();
    session.setup.mockInput.pressKey("]");
    await session.settle();
    const lines = runAgent(HERO_COMMENTS_COMMANDS, shotCwd, shotEnv);
    await app.actions.refresh();
    await session.settle();
    return [...gridOf(session.capture()), ...agentPane(lines, 144)];
  });
}

{
  const { shotCwd, shotHome, shotEnv } = isolatedProject("hero-plan");
  hacopa(shotCwd, shotHome, ["ticket", "update", "8", "--status", "Done"]);
  hacopa(shotCwd, shotHome, ["ticket", "update", "15", "--status", "In progress"]);
  await shotIn(shotCwd, shotEnv, "hero-plan", { cols: 160, rows: 31 }, async (session) => {
    const plan = session.app.getState().project?.plans[0];
    if (plan === undefined) throw new Error("no plan");
    session.app.actions.showPage("plans");
    session.app.actions.pushPlan(plan.id);
    await session.settle();
    const lines = runAgent(HERO_PLAN_COMMANDS, shotCwd, shotEnv);
    await session.app.actions.refresh();
    await session.settle();
    await click(session, "#13 ");
    return [...gridOf(session.capture()), ...agentPane(lines, 160)];
  });
  await paintCollage(
    [
      {
        path: join(OUT, "hero-board.png"),
        style: "top: 0; left: 0; width: 62%; z-index: 1; filter: brightness(0.92);",
      },
      {
        path: join(OUT, "hero-comments.png"),
        style: "top: 11%; right: 0; width: 65%; z-index: 2; filter: brightness(0.96);",
      },
      {
        path: join(OUT, "hero-plan.png"),
        style: "bottom: 0; left: 8%; width: 76%; z-index: 3;",
      },
    ],
    { width: 1280, height: 912 },
    join(OUT, "hero.png"),
  );
  console.log(join(OUT, "hero.png"));
}

if (heroCollageOnly) process.exit(0);

makeSampleProject(cwd, home);
hacopa(cwd, home, ["settings", "set", "theme", HACOPA.name, "--scope", "user"]);
hacopa(cwd, home, ["settings", "set", "name", "maya", "--scope", "user"]);
// Apply the sample agent updates so the remaining shots reflect #8 done and #15 in progress.
runAgent(AGENT_COMMANDS, cwd, env);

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
