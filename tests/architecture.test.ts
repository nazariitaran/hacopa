import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { join, posix } from "node:path";

interface SourceFile {
  path: string;
  source: string;
  imports: { kind: Bun.ImportKind; specifier: string }[];
}

type FileMap = Map<string, SourceFile>;

interface Violation {
  rule: string;
  file: string;
  message: string;
}

interface Rule {
  name: string;
  check(files: FileMap): Violation[];
}

type Layer = "main" | "core" | "log" | "store" | "service" | "cli" | "tui";

type Target =
  | { kind: "file"; path: string; layer: Layer | undefined }
  | { kind: "builtin"; name: string }
  | { kind: "package"; name: string }
  | { kind: "manifest" }
  | { kind: "unresolved" };

const LAYER_FOLDERS: readonly Layer[] = ["core", "log", "store", "service", "cli", "tui"];

const NETWORK_MODULES = [
  "node:net",
  "node:http",
  "node:https",
  "node:http2",
  "node:tls",
  "node:dgram",
];

const UI_PACKAGES = ["@opentui/*", "react"];

interface LayerPolicy {
  layers: readonly Layer[];
  dynamicLayers?: readonly Layer[];
  packages?: readonly string[];
  bannedBuiltins?: readonly string[];
  manifest: boolean;
}

const POLICIES: Record<Layer, LayerPolicy> = {
  main: {
    layers: ["core", "cli", "log", "service", "store"],
    dynamicLayers: ["tui"],
    manifest: true,
  },
  core: {
    layers: [],
    bannedBuiltins: ["node:fs", "node:fs/promises", "bun:sqlite", ...NETWORK_MODULES],
    manifest: false,
  },
  log: { layers: ["core"], manifest: true },
  store: { layers: ["core"], manifest: true },
  service: { layers: ["core", "store", "log"], manifest: true },
  cli: { layers: ["core", "service", "log"], manifest: true },
  tui: { layers: ["core", "service", "log"], packages: UI_PACKAGES, manifest: true },
};

const SOURCE_GLOB = new Bun.Glob("src/**/*.{ts,tsx,js,jsx,mjs,cjs}");
/** Files imported as text, such as SQL and markdown; they import nothing themselves. */
const TEXT_GLOB = new Bun.Glob("src/**/*.{sql,md}");

function scanTree(base: string): FileMap {
  const files: FileMap = new Map();
  for (const path of SOURCE_GLOB.scanSync({ cwd: base })) {
    const source = readFileSync(join(base, path), "utf8");
    const loader = /\.[jt]sx$/.test(path) ? "tsx" : "ts";
    // The scanner rejects a shebang line, which src/main.ts needs for bun link.
    const code = source.replace(/^#!.*/, "");
    const imports = new Bun.Transpiler({ loader })
      .scanImports(code)
      .map((record) => ({ kind: record.kind, specifier: record.path }));
    // The scanner drops type-only imports and exports; they are checked as static imports.
    for (const specifier of fromClauses(code)) {
      if (!imports.some((record) => record.specifier === specifier)) {
        imports.push({ kind: "import-statement", specifier });
      }
    }
    files.set(path, { path, source, imports });
  }
  for (const path of TEXT_GLOB.scanSync({ cwd: base })) {
    files.set(path, { path, source: readFileSync(join(base, path), "utf8"), imports: [] });
  }
  return files;
}

const FROM_CLAUSE = /^\s*(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']+)["']/gm;
const EXPORT_FROM = /^\s*export\b[^;'"]*?\bfrom\s*["']([^"']+)["']/gm;

function fromClauses(code: string): string[] {
  return [...code.matchAll(FROM_CLAUSE)].map((match) => match[1] ?? "");
}

function layerOf(path: string): Layer | undefined {
  if (path === "src/main.ts") return "main";
  const folder = path.split("/")[1];
  return LAYER_FOLDERS.find((layer) => layer === folder);
}

function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return (specifier.startsWith("@") ? parts.slice(0, 2) : parts.slice(0, 1)).join("/");
}

function matchesPackage(name: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) =>
    pattern.endsWith("/*") ? name.startsWith(pattern.slice(0, -1)) : name === pattern,
  );
}

function resolve(files: FileMap, from: string, specifier: string): Target {
  if (specifier.startsWith(".")) {
    const base = posix.normalize(posix.join(posix.dirname(from), specifier));
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
      if (files.has(candidate)) return { kind: "file", path: candidate, layer: layerOf(candidate) };
    }
    return base === "package.json" ? { kind: "manifest" } : { kind: "unresolved" };
  }
  if (specifier === "bun" || specifier.startsWith("bun:")) {
    return { kind: "builtin", name: specifier };
  }
  if (isBuiltin(specifier)) {
    return { kind: "builtin", name: `node:${specifier.replace(/^node:/, "")}` };
  }
  if (specifier.startsWith("/")) return { kind: "unresolved" };
  return { kind: "package", name: packageName(specifier) };
}

function isStatic(kind: Bun.ImportKind): boolean {
  return kind !== "dynamic-import";
}

function layerProblem(layer: Layer, target: Target, kind: Bun.ImportKind): string | undefined {
  const policy = POLICIES[layer];
  switch (target.kind) {
    case "file": {
      if (target.layer === undefined) return `reaches ${target.path}, which is in no layer`;
      if (target.layer === layer) return undefined;
      if (policy.layers.includes(target.layer)) return undefined;
      if (policy.dynamicLayers?.includes(target.layer)) {
        return isStatic(kind)
          ? `reaches ${target.layer} statically; ${layer} reaches ${target.layer} only through import()`
          : undefined;
      }
      const allowed =
        policy.layers.length > 0 ? policy.layers.join(", ") : `nothing outside ${layer}`;
      return `reaches ${target.layer}; ${layer} may import ${allowed}`;
    }
    case "package":
      return matchesPackage(target.name, policy.packages ?? [])
        ? undefined
        : `${layer} may not import the package ${target.name}`;
    case "builtin":
      return policy.bannedBuiltins?.includes(target.name)
        ? `${layer} may not import a file, database, network or OpenTUI module`
        : undefined;
    case "manifest":
      return policy.manifest ? undefined : `${layer} may import nothing outside ${layer}`;
    case "unresolved":
      return "resolves to no file in src/";
  }
}

const layerTable: Rule = {
  name: "layer table",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      const layer = layerOf(file.path);
      if (layer === undefined) {
        violations.push({
          rule: this.name,
          file: file.path,
          message: "is in no layer; code lives in src/main.ts or a layer folder",
        });
        continue;
      }
      for (const { kind, specifier } of file.imports) {
        const problem = layerProblem(layer, resolve(files, file.path, specifier), kind);
        if (problem !== undefined) {
          violations.push({
            rule: this.name,
            file: file.path,
            message: `imports "${specifier}": ${problem}`,
          });
        }
      }
    }
    return violations;
  },
};

const cliLoadsNoTui: Rule = {
  name: "CLI loads no TUI",
  check(files) {
    const chains = new Map<string, string[]>();
    const queue: string[] = [];
    for (const path of files.keys()) {
      if (path === "src/main.ts" || path.startsWith("src/cli/")) {
        chains.set(path, [path]);
        queue.push(path);
      }
    }
    const violations: Violation[] = [];
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      const file = files.get(path);
      const chain = chains.get(path) ?? [path];
      if (file === undefined) continue;
      for (const { kind, specifier } of file.imports) {
        if (!isStatic(kind)) continue;
        const target = resolve(files, path, specifier);
        const loadsUi =
          (target.kind === "package" && matchesPackage(target.name, UI_PACKAGES)) ||
          (target.kind === "file" && target.layer === "tui");
        if (loadsUi) {
          violations.push({
            rule: this.name,
            file: path,
            message: `imports "${specifier}", loaded on the CLI path ${chain.join(" -> ")}`,
          });
        } else if (target.kind === "file" && !chains.has(target.path)) {
          chains.set(target.path, [...chain, target.path]);
          queue.push(target.path);
        }
      }
    }
    return violations;
  },
};

const noNetworkModule: Rule = {
  name: "no network module",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      for (const { specifier } of file.imports) {
        const target = resolve(files, file.path, specifier);
        if (target.kind === "builtin" && NETWORK_MODULES.includes(target.name)) {
          violations.push({
            rule: this.name,
            file: file.path,
            message: `imports "${specifier}"; hacopa opens no network connection`,
          });
        }
      }
    }
    return violations;
  },
};

const UPDATE_CHECK = "src/service/update-check.ts";
const FETCH = /\bfetch\b/;
/** String literals, so a word in one, such as SQL's `fetch`, is not taken for code. */
const STRING_LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;

/**
 * Each file the CLI can load, with the chain of imports that reaches it: dynamic imports count, as
 * the commands load their handlers that way, all but those into the TUI, which only `main` makes.
 */
function cliPath(files: FileMap): Map<string, string[]> {
  const chains = new Map<string, string[]>();
  const queue: string[] = [];
  for (const path of files.keys()) {
    if (path === "src/main.ts" || path.startsWith("src/cli/")) {
      chains.set(path, [path]);
      queue.push(path);
    }
  }
  for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
    const chain = chains.get(path) ?? [path];
    for (const { kind, specifier } of files.get(path)?.imports ?? []) {
      const target = resolve(files, path, specifier);
      if (target.kind !== "file" || chains.has(target.path)) continue;
      if (!isStatic(kind) && target.layer === "tui") continue;
      chains.set(target.path, [...chain, target.path]);
      queue.push(target.path);
    }
  }
  return chains;
}

const fetchOnlyInUpdateCheck: Rule = {
  name: "fetch only in the update check",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (file.path === UPDATE_CHECK || !/\.[jt]sx?$/.test(file.path)) continue;
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      // Transpiling drops comments, so a comment that names fetch passes.
      const code = new Bun.Transpiler({ loader }).transformSync(file.source);
      if (FETCH.test(code.replace(STRING_LITERAL, '""'))) {
        violations.push({
          rule: this.name,
          file: file.path,
          message: `uses fetch; only ${UPDATE_CHECK} makes a network request`,
        });
      }
    }
    const chain = cliPath(files).get(UPDATE_CHECK);
    if (chain !== undefined) {
      violations.push({
        rule: this.name,
        file: chain.at(-2) ?? UPDATE_CHECK,
        message: `loads ${UPDATE_CHECK} on the CLI path ${chain.join(" -> ")}; only the TUI checks for updates`,
      });
    }
    return violations;
  },
};

const testFlagsInTui: Rule = {
  name: "test flags in tui",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (layerOf(file.path) === "tui" || !file.source.includes("HACOPA_TEST_")) continue;
      violations.push({
        rule: this.name,
        file: file.path,
        message: "reads a HACOPA_TEST_ flag; only tui reads them, so the CLI never acts on one",
      });
    }
    return violations;
  },
};

const HANDLE = "src/service/handle.ts";

/** The store interface and its providers; `store/paths` and the registry are plain functions. */
function isStoreModule(path: string): boolean {
  return path === "src/store/store.ts" || path.startsWith("src/store/sqlite/");
}

const storeStaysInService: Rule = {
  name: "store stays in service",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      const layer = layerOf(file.path);
      if (layer === "service") {
        for (const [, specifier = ""] of file.source.matchAll(EXPORT_FROM)) {
          const target = resolve(files, file.path, specifier);
          if (target.kind === "file" && isStoreModule(target.path)) {
            violations.push({
              rule: this.name,
              file: file.path,
              message: `re-exports "${specifier}"; service hands out no store module`,
            });
          }
        }
      }
      if (layer === "service") continue;
      for (const { specifier } of file.imports) {
        const target = resolve(files, file.path, specifier);
        if (target.kind === "file" && target.path === HANDLE) {
          violations.push({
            rule: this.name,
            file: file.path,
            message: `imports "${specifier}"; only service reaches a project's store`,
          });
        }
      }
    }
    return violations;
  },
};

const APP_STATE = "src/tui/state/";

const appStateHasNoUi: Rule = {
  name: "app state has no UI",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (!file.path.startsWith(APP_STATE)) continue;
      for (const { specifier } of file.imports) {
        const target = resolve(files, file.path, specifier);
        const ui = target.kind === "package" && matchesPackage(target.name, UI_PACKAGES);
        // Another tui module may load OpenTUI or React itself.
        const tui =
          target.kind === "file" && target.layer === "tui" && !target.path.startsWith(APP_STATE);
        if (ui || tui) {
          violations.push({
            rule: this.name,
            file: file.path,
            message: `imports "${specifier}"; the app state runs without a renderer`,
          });
        }
      }
    }
    return violations;
  },
};

/** The state reaches files only through service, so no file module can start a watcher. */
const STATE_BANNED_MODULES = ["node:timers", "node:timers/promises", "node:fs", "node:fs/promises"];
/** Names that start a timer, called or passed on; `watch` only as a call, since it is a common word. */
const TIMER_OR_WATCHER =
  /\b(setTimeout|setInterval|setImmediate|watchFile)\b|\bwatch\s*\(|\bBun\s*\.\s*sleep(Sync)?\b/g;

const appStateWaitsForNothing: Rule = {
  name: "app state has no timer or watcher",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (!file.path.startsWith(APP_STATE)) continue;
      const found = new Set<string>();
      for (const { specifier } of file.imports) {
        const target = resolve(files, file.path, specifier);
        if (target.kind === "builtin" && STATE_BANNED_MODULES.includes(target.name)) {
          found.add(`"${specifier}"`);
        }
      }
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      // Transpiling drops comments, so a comment that names a timer passes.
      const code = new Bun.Transpiler({ loader }).transformSync(file.source);
      for (const [match] of code.matchAll(TIMER_OR_WATCHER)) {
        found.add(match.replace(/\s*\($/, "").replace(/\s/g, ""));
      }
      for (const what of found) {
        violations.push({
          rule: this.name,
          file: file.path,
          message: `uses ${what}; the state changes only through its actions`,
        });
      }
    }
    return violations;
  },
};

/** The keymap is the one key dispatcher; a raw key listener belongs to commands or a widget. */
const KEY_LISTENER_FOLDERS = ["src/tui/commands/", "src/tui/widgets/"];

const keyListenersStayInCommands: Rule = {
  name: "useKeyboard only in commands and widgets",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (!/\.[jt]sx?$/.test(file.path)) continue;
      if (KEY_LISTENER_FOLDERS.some((folder) => file.path.startsWith(folder))) continue;
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      // Transpiling drops comments, so a comment that names it passes.
      const code = new Bun.Transpiler({ loader }).transformSync(file.source);
      if (!/\buseKeyboard\b/.test(code)) continue;
      violations.push({
        rule: this.name,
        file: file.path,
        message: "uses useKeyboard; keys reach the app through the keymap's command layers",
      });
    }
    return violations;
  },
};

const WIDGET_KIT = "src/tui/widgets/";

/**
 * OpenTUI's text element and its inline nodes, its code element, and the kit's own lines and canvas:
 * each draws strings.
 */
const TEXT_ELEMENTS = new Set([
  "text",
  "code",
  "span",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "a",
  "kit-line",
  "kit-page-line",
  "kit-canvas",
]);
/** An element made from a tag name, as JSX transpiles to or as `createElement` makes it. */
const ELEMENT_CALL = /\b(?:jsx\w*|createElement)\s*\(\s*(["'`])([a-z][\w-]*)\1\s*,\s*/g;

const QUOTES = new Set(['"', "'", "`"]);
const OPENERS = new Set(["{", "(", "["]);
const CLOSERS = new Set(["}", ")", "]"]);

/** The index after the string or template literal that starts at `start`, `${...}` included. */
function skipQuoted(code: string, start: number): number {
  const quote = code[start];
  for (let i = start + 1; i < code.length; i++) {
    const c = code[i];
    if (c === "\\") i++;
    else if (c === quote) return i + 1;
    else if (quote === "`" && c === "$" && code[i + 1] === "{") i = skipBracketed(code, i + 1) - 1;
  }
  return code.length;
}

/** The index after the bracketed code that starts at `start`, with its strings skipped whole. */
function skipBracketed(code: string, start: number): number {
  let depth = 0;
  for (let i = start; i < code.length; i++) {
    const c = code[i] ?? "";
    if (QUOTES.has(c)) i = skipQuoted(code, i) - 1;
    else if (OPENERS.has(c)) depth++;
    else if (CLOSERS.has(c) && --depth === 0) return i + 1;
  }
  return code.length;
}

/** The keys of the object literal that starts at `start`, at its top level only; a spread is none. */
function topLevelKeys(code: string, start: number): string[] {
  const keys: string[] = [];
  let expectKey = true;
  for (let i = start + 1; i < code.length; ) {
    const c = code[i] ?? "";
    if (c === "}") return keys;
    if (QUOTES.has(c)) {
      const end = skipQuoted(code, i);
      if (expectKey) keys.push(code.slice(i + 1, end - 1));
      expectKey = false;
      i = end;
    } else if (OPENERS.has(c)) {
      expectKey = false;
      i = skipBracketed(code, i);
    } else if (c === ",") {
      expectKey = true;
      i++;
    } else if (expectKey && code.startsWith("...", i)) {
      expectKey = false;
      i += 3;
    } else if (expectKey && /[A-Za-z_$]/.test(c)) {
      const key = /^[\w$]+/.exec(code.slice(i))?.[0] ?? c;
      keys.push(key);
      expectKey = false;
      i += key.length;
    } else {
      i++;
    }
  }
  return keys;
}

const textOnlyInKit: Rule = {
  name: "text only in the widget kit",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (file.path.startsWith(WIDGET_KIT) || /\.(?:sql|md)$/.test(file.path)) continue;
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      // Transpiling drops comments and turns JSX into calls with the tag name first.
      const code = new Bun.Transpiler({ loader }).transformSync(file.source.replace(/^#!.*/, ""));
      const found = new Set<string>();
      for (const match of code.matchAll(ELEMENT_CALL)) {
        const tag = match[2] ?? "";
        const props = match.index + match[0].length;
        if (TEXT_ELEMENTS.has(tag)) found.add(`draws a raw <${tag}>`);
        else if (code[props] === "{" && topLevelKeys(code, props).includes("content")) {
          found.add(`passes content to <${tag}>`);
        }
      }
      for (const what of found) {
        violations.push({
          rule: this.name,
          file: file.path,
          message: `${what}; text reaches the screen through the widget kit in ${WIDGET_KIT}, which strips escape sequences`,
        });
      }
    }
    return violations;
  },
};

/** OpenTUI's markdown renderable, by its element or its class, which `extend()` could register. */
const MARKDOWN_RENDERABLE = /\bMarkdownRenderable\b/;

const noMarkdownElement: Rule = {
  name: "no OpenTUI markdown element",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (!/\.[jt]sx?$/.test(file.path)) continue;
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      const code = new Bun.Transpiler({ loader }).transformSync(file.source.replace(/^#!.*/, ""));
      const found = new Set<string>();
      for (const match of code.matchAll(ELEMENT_CALL)) {
        if (match[2] === "markdown") found.add("draws OpenTUI's <markdown>");
      }
      if (MARKDOWN_RENDERABLE.test(code)) found.add("uses MarkdownRenderable");
      for (const what of found) {
        violations.push({
          rule: this.name,
          file: file.path,
          message: `${what}; pages are drawn by the reader in ${WIDGET_KIT}markdown/`,
        });
      }
    }
    return violations;
  },
};

const THEMES = "src/core/themes/";

/** OpenTUI's colour names, which `fg`, `bg` and the `*Color` props take as well as hex. */
const COLOUR_NAMES =
  "transparent|black|white|red|green|blue|yellow|cyan|magenta|silver|gr[ae]y|maroon|olive|lime|aqua|teal|navy|fuchsia|purple|orange|bright(?:black|red|green|blue|yellow|cyan|magenta|white)";
/** A whole string that is a hex colour, so `#tag` or `# Heading` is not one. */
const HEX_STRING = /(["'`])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\1/gi;
const CSS_FUNCTION = /\b(?:rgba?|hsla?)\s*\(/gi;
const COLOUR_CALL = /\b(?:fromHex|fromInts|fromValues|parseColor)\s*\(\s*["'`\d.-]/g;
const NAMED_COLOUR = new RegExp(
  `\\b(?:fg|bg|\\w*Colou?r)\\s*:\\s*(["'\`])(?:${COLOUR_NAMES})\\1`,
  "gi",
);

const colourLiteralsInThemes: Rule = {
  name: "colours only in themes",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (file.path.startsWith(THEMES) || /\.(?:sql|md)$/.test(file.path)) continue;
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      // Transpiling drops comments and turns JSX props into object keys.
      const code = new Bun.Transpiler({ loader }).transformSync(file.source.replace(/^#!.*/, ""));
      const found = new Set<string>();
      for (const pattern of [HEX_STRING, CSS_FUNCTION, COLOUR_CALL, NAMED_COLOUR]) {
        for (const [match] of code.matchAll(pattern)) found.add(match.replace(/\s+/g, " "));
      }
      for (const what of found) {
        violations.push({
          rule: this.name,
          file: file.path,
          message: `has the colour literal ${what}; colours come from a theme in ${THEMES}`,
        });
      }
    }
    return violations;
  },
};

/** The packages only tests and scripts use, such as the reference markdown parsers. */
const TEST_ONLY_PACKAGES: readonly string[] = Object.keys(
  JSON.parse(readFileSync(join(import.meta.dir, "../package.json"), "utf8")).devDependencies ?? {},
);

const noTestOnlyPackage: Rule = {
  name: "no test-only package",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      for (const { specifier } of file.imports) {
        const target = resolve(files, file.path, specifier);
        if (target.kind === "package" && TEST_ONLY_PACKAGES.includes(target.name)) {
          violations.push({
            rule: this.name,
            file: file.path,
            message: `imports "${specifier}"; ${target.name} is a devDependency, for tests and scripts only`,
          });
        }
      }
    }
    return violations;
  },
};

const TREE_SITTER_API =
  /\b(?:TreeSitterClient|getTreeSitterClient|addFiletypeParser|addDefaultParsers|CodeRenderable)\b/;

const noTreeSitter: Rule = {
  name: "no Tree-sitter client",
  check(files) {
    const violations: Violation[] = [];
    for (const file of files.values()) {
      if (!/\.[jt]sx?$/.test(file.path)) continue;
      const loader = /\.[jt]sx$/.test(file.path) ? "tsx" : "ts";
      const code = new Bun.Transpiler({ loader }).transformSync(file.source.replace(/^#!.*/, ""));
      if (!TREE_SITTER_API.test(code)) continue;
      violations.push({
        rule: this.name,
        file: file.path,
        message:
          "uses OpenTUI's Tree-sitter API; syntax highlighting uses built-in tokenizers in src/core/syntax-highlight.ts",
      });
    }
    return violations;
  },
};

const RULES: Rule[] = [
  layerTable,
  cliLoadsNoTui,
  noNetworkModule,
  fetchOnlyInUpdateCheck,
  testFlagsInTui,
  storeStaysInService,
  appStateHasNoUi,
  appStateWaitsForNothing,
  keyListenersStayInCommands,
  colourLiteralsInThemes,
  textOnlyInKit,
  noMarkdownElement,
  noTreeSitter,
  noTestOnlyPackage,
];

function report(violations: Violation[]): string[] {
  return violations.map(({ rule, file, message }) => `${file} ${message} [${rule}]`);
}

function checkAll(files: FileMap): string[] {
  return RULES.flatMap((rule) => report(rule.check(files)));
}

const MARKDOWN_RULE =
  "pages are drawn by the reader in src/tui/widgets/markdown/ [no OpenTUI markdown element]";
const REPO = join(import.meta.dir, "..");
const FIXTURES = join(import.meta.dir, "fixtures/architecture");

describe("src/", () => {
  let srcFiles: FileMap;
  beforeAll(() => {
    srcFiles = scanTree(REPO);
  });

  test("the scan finds src/main.ts", () => {
    expect(srcFiles.has("src/main.ts")).toBe(true);
  });

  for (const rule of RULES) {
    test(rule.name, () => {
      expect(report(rule.check(srcFiles))).toEqual([]);
    });
  }
});

describe("fixtures", () => {
  test("a tree that follows every rule passes", () => {
    const files = scanTree(join(FIXTURES, "valid"));
    expect(files.size).toBeGreaterThan(0);
    expect(checkAll(files)).toEqual([]);
  });

  test("an OpenTUI import in core", () => {
    expect(checkAll(scanTree(join(FIXTURES, "opentui-in-core")))).toEqual([
      'src/core/theme.ts imports "@opentui/core": core may not import the package @opentui/core [layer table]',
    ]);
  });

  test("a store import in cli", () => {
    expect(checkAll(scanTree(join(FIXTURES, "store-in-cli")))).toEqual([
      'src/cli/list.ts imports "../store/database.ts": reaches store; cli may import core, service, log [layer table]',
    ]);
  });

  test("a static tui import in main.ts", () => {
    expect(checkAll(scanTree(join(FIXTURES, "static-tui-in-main")))).toEqual([
      'src/main.ts imports "./tui/main.tsx": reaches tui statically; main reaches tui only through import() [layer table]',
      'src/main.ts imports "./tui/main.tsx", loaded on the CLI path src/main.ts [CLI loads no TUI]',
    ]);
  });

  test("a react import reached from the CLI through another layer", () => {
    expect(checkAll(scanTree(join(FIXTURES, "react-on-cli-path")))).toEqual([
      'src/service/tickets.ts imports "react": service may not import the package react [layer table]',
      'src/service/tickets.ts imports "react", loaded on the CLI path src/cli/list.ts -> src/service/tickets.ts [CLI loads no TUI]',
    ]);
  });

  test("a tui import in cli, even through import()", () => {
    expect(checkAll(scanTree(join(FIXTURES, "tui-from-cli")))).toEqual([
      'src/cli/run.ts imports "../tui/main.tsx": reaches tui; cli may import core, service, log [layer table]',
    ]);
  });

  test("a test flag read outside tui", () => {
    expect(checkAll(scanTree(join(FIXTURES, "test-flag-outside-tui")))).toEqual([
      "src/cli/run.ts reads a HACOPA_TEST_ flag; only tui reads them, so the CLI never acts on one [test flags in tui]",
    ]);
  });

  test("a type-only store import in cli", () => {
    expect(checkAll(scanTree(join(FIXTURES, "store-type-in-cli")))).toEqual([
      'src/cli/list.ts imports "../store/store.ts": reaches store; cli may import core, service, log [layer table]',
    ]);
  });

  test("a store type re-exported from service", () => {
    expect(checkAll(scanTree(join(FIXTURES, "store-reexport-in-service")))).toEqual([
      'src/service/projects.ts re-exports "../store/store.ts"; service hands out no store module [store stays in service]',
    ]);
  });

  test("the project handle's module imported from cli", () => {
    expect(checkAll(scanTree(join(FIXTURES, "handle-in-cli")))).toEqual([
      'src/cli/list.ts imports "../service/handle.ts"; only service reaches a project\'s store [store stays in service]',
    ]);
  });

  test("OpenTUI, React and other tui imports in the app state, a type-only one included", () => {
    expect(checkAll(scanTree(join(FIXTURES, "ui-in-app-state"))).sort()).toEqual([
      'src/tui/state/app-state.ts imports "@opentui/core"; the app state runs without a renderer [app state has no UI]',
      'src/tui/state/app-state.ts imports "react"; the app state runs without a renderer [app state has no UI]',
      'src/tui/state/frame.ts imports "../root-frame.tsx"; the app state runs without a renderer [app state has no UI]',
    ]);
  });

  test("timers, an alias of one, a file watcher, a sleep, and the timers and file modules in the app state", () => {
    const rule = "the state changes only through its actions [app state has no timer or watcher]";
    expect(checkAll(scanTree(join(FIXTURES, "timer-in-app-state"))).sort()).toEqual([
      `src/tui/state/alias.ts uses setTimeout; ${rule}`,
      `src/tui/state/files.ts uses "node:fs/promises"; ${rule}`,
      `src/tui/state/follow.ts uses "node:fs"; ${rule}`,
      `src/tui/state/follow.ts uses watch; ${rule}`,
      `src/tui/state/later.ts uses "node:timers/promises"; ${rule}`,
      `src/tui/state/poll.ts uses setInterval; ${rule}`,
      `src/tui/state/sleep.ts uses Bun.sleep; ${rule}`,
    ]);
  });

  test("useKeyboard outside commands and widgets, an aliased one included", () => {
    const rule =
      "uses useKeyboard; keys reach the app through the keymap's command layers [useKeyboard only in commands and widgets]";
    expect(checkAll(scanTree(join(FIXTURES, "use-keyboard-outside-commands"))).sort()).toEqual([
      `src/tui/root-frame.tsx ${rule}`,
      `src/tui/screens/board.tsx ${rule}`,
    ]);
  });

  test("colour literals outside src/core/themes/, and #-strings that are no colour", () => {
    const rule = "colours come from a theme in src/core/themes/ [colours only in themes]";
    expect(checkAll(scanTree(join(FIXTURES, "colour-literal"))).sort()).toEqual([
      `src/tui/frame.tsx has the colour literal "#0000ff"; ${rule}`,
      `src/tui/frame.tsx has the colour literal "#FFFFFF"; ${rule}`,
      `src/tui/frame.tsx has the colour literal "#fff"; ${rule}`,
      `src/tui/frame.tsx has the colour literal borderColor: "white"; ${rule}`,
      `src/tui/frame.tsx has the colour literal fromHex("; ${rule}`,
      `src/tui/frame.tsx has the colour literal fromInts(2; ${rule}`,
      `src/tui/frame.tsx has the colour literal rgb(; ${rule}`,
    ]);
  });

  test("text drawn outside the widget kit, through JSX, createElement or a content prop, past quotes and templates but not a spread", () => {
    const markdown = MARKDOWN_RULE;
    const rule =
      "text reaches the screen through the widget kit in src/tui/widgets/, which strips escape sequences [text only in the widget kit]";
    expect(checkAll(scanTree(join(FIXTURES, "text-outside-kit"))).sort()).toEqual([
      `src/tui/frame.tsx draws OpenTUI's <markdown>; ${markdown}`,
      `src/tui/frame.tsx draws a raw <span>; ${rule}`,
      `src/tui/frame.tsx draws a raw <text>; ${rule}`,
      `src/tui/frame.tsx passes content to <markdown>; ${rule}`,
      `src/tui/screens/board.tsx draws a raw <b>; ${rule}`,
      `src/tui/screens/board.tsx draws a raw <code>; ${rule}`,
      `src/tui/screens/board.tsx draws a raw <kit-canvas>; ${rule}`,
      `src/tui/screens/board.tsx draws a raw <kit-line>; ${rule}`,
      `src/tui/screens/board.tsx draws a raw <kit-page-line>; ${rule}`,
      `src/tui/screens/quotes.tsx draws OpenTUI's <markdown>; ${markdown}`,
      `src/tui/screens/quotes.tsx draws a raw <code>; ${rule}`,
      `src/tui/screens/quotes.tsx passes content to <markdown>; ${rule}`,
    ]);
  });

  test("OpenTUI's code element outside the widget kit, with or without content", () => {
    const rule =
      "text reaches the screen through the widget kit in src/tui/widgets/, which strips escape sequences [text only in the widget kit]";
    expect(checkAll(scanTree(join(FIXTURES, "code-outside-kit")))).toEqual([
      `src/tui/docs/snippet.tsx draws a raw <code>; ${rule}`,
    ]);
  });

  test("OpenTUI's markdown element or class anywhere, the widget kit included", () => {
    expect(checkAll(scanTree(join(FIXTURES, "markdown-element"))).sort()).toEqual([
      `src/tui/docs/view.ts draws OpenTUI's <markdown>; ${MARKDOWN_RULE}`,
      `src/tui/widgets/markdown/extended.ts uses MarkdownRenderable; ${MARKDOWN_RULE}`,
      `src/tui/widgets/page.tsx draws OpenTUI's <markdown>; ${MARKDOWN_RULE}`,
    ]);
  });

  test("a node:http import", () => {
    expect(checkAll(scanTree(join(FIXTURES, "network-import")))).toEqual([
      'src/store/sync.ts imports "node:http"; hacopa opens no network connection [no network module]',
    ]);
  });

  test("fetch outside the update check, and the update check loaded by the CLI through import()", () => {
    expect(checkAll(scanTree(join(FIXTURES, "fetch-outside-update-check"))).sort()).toEqual([
      "src/cli/run.ts loads src/service/update-check.ts on the CLI path src/cli/run.ts -> src/service/update-check.ts; only the TUI checks for updates [fetch only in the update check]",
      "src/store/sync.ts uses fetch; only src/service/update-check.ts makes a network request [fetch only in the update check]",
    ]);
  });

  test("a test-only package in the markdown parser, and a file outside core", () => {
    expect(checkAll(scanTree(join(FIXTURES, "test-package-in-src"))).sort()).toEqual([
      'src/core/markdown/reference.ts imports "../../store/paths.ts": reaches store; core may import nothing outside core [layer table]',
      'src/core/markdown/reference.ts imports "commonmark": core may not import the package commonmark [layer table]',
      'src/core/markdown/reference.ts imports "commonmark"; commonmark is a devDependency, for tests and scripts only [no test-only package]',
      'src/tui/compare.ts imports "micromark": tui may not import the package micromark [layer table]',
      'src/tui/compare.ts imports "micromark"; micromark is a devDependency, for tests and scripts only [no test-only package]',
    ]);
  });

  test("OpenTUI's Tree-sitter API anywhere in src/", () => {
    expect(checkAll(scanTree(join(FIXTURES, "tree-sitter")))).toEqual([
      "src/tui/docs/highlight.ts uses OpenTUI's Tree-sitter API; syntax highlighting uses built-in tokenizers in src/core/syntax-highlight.ts [no Tree-sitter client]",
    ]);
  });
});
