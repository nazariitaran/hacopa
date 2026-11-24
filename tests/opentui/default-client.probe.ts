// Run by tree-sitter.test.tsx in a process of its own, with XDG_DATA_HOME and HOME set to temporary
// folders: OpenTUI's default Tree-sitter client is a process-wide singleton, and its data path is read
// once from the environment. Prints one JSON object on stdout.
import { readdirSync } from "node:fs";
import {
  CodeRenderable,
  destroyTreeSitterClient,
  rgbToHex,
  SyntaxStyle,
  TreeSitterClient,
} from "@opentui/core";
import { createTestRenderer } from "@opentui/core/testing";
import "@opentui/react";

const xdgDataHome = process.env.XDG_DATA_HOME ?? "";
const ownDataPath = process.argv[2] ?? "";
const WAIT_MS = 10_000;

type Singletons = Record<string, unknown>;

function defaultClient(): TreeSitterClient | undefined {
  const bag = (globalThis as Record<symbol, Singletons | undefined>)[
    Symbol.for("@opentui/core/singleton")
  ];
  return bag?.["tree-sitter-client"] as TreeSitterClient | undefined;
}

function listing(folder: string): string[] {
  return readdirSync(folder, { recursive: true }).map(String).sort();
}

function hasWorker(client: TreeSitterClient | undefined): boolean {
  return (client as unknown as { worker?: unknown } | undefined)?.worker !== undefined;
}

const report: Record<string, unknown> = {};

const setup = await createTestRenderer({ width: 60, height: 10 });
await setup.renderOnce();
report.afterRendererStart = {
  defaultClient: defaultClient() !== undefined,
  xdg: listing(xdgDataHome),
};

const style = SyntaxStyle.fromStyles(
  { keyword: { fg: "#ff0000" }, default: { fg: "#ffffff" } },
  setup.renderer.nativeScene,
);
const content = "const answer: number = 42;\n";

const own = new TreeSitterClient({ dataPath: ownDataPath });
const withClient = new CodeRenderable(setup.renderer, {
  content,
  filetype: "typescript",
  syntaxStyle: style,
  treeSitterClient: own,
});
report.withClientProp = {
  usesGivenClient: withClient.treeSitterClient === own,
  defaultClient: defaultClient() !== undefined,
  xdg: listing(xdgDataHome),
};

const withoutClient = new CodeRenderable(setup.renderer, {
  content,
  filetype: "typescript",
  syntaxStyle: style,
});
const created = defaultClient();
report.withoutClientProp = {
  usesDefaultClient: created !== undefined && withoutClient.treeSitterClient === created,
  workerStarted: hasWorker(created),
  initialized: created?.isInitialized() ?? false,
  xdg: listing(xdgDataHome),
};

setup.renderer.root.add(withoutClient);
function highlighted(): boolean {
  try {
    return setup
      .captureSpans()
      .lines.some((line) => line.spans.some((span) => rgbToHex(span.fg) === "#ff0000"));
  } catch {
    // The buffer is busy while a render the highlights requested is in flight.
    return false;
  }
}
const deadline = performance.now() + WAIT_MS;
while (!highlighted() && performance.now() < deadline) {
  await setup.renderOnce();
  await Bun.sleep(20);
}
report.afterFirstHighlight = {
  highlighted: highlighted(),
  xdg: listing(xdgDataHome),
  ownDataPath: listing(ownDataPath),
};

await destroyTreeSitterClient();
await own.destroy();
setup.renderer.destroy();
console.log(JSON.stringify(report));
process.exit(0);
