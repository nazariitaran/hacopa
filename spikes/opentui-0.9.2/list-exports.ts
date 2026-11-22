// Prints what the pinned OpenTUI packages export: renderables, JSX elements, React hooks, keymap exports.
// Usage: bun spikes/opentui-0.9.2/list-exports.ts > spikes/opentui-0.9.2/results/exports.txt
import * as core from "@opentui/core";
import * as keymap from "@opentui/keymap";
import * as react from "@opentui/react";
import * as keymapAddons from "@opentui/keymap/addons/opentui";
import * as keymapExtras from "@opentui/keymap/extras";
import * as keymapOpentui from "@opentui/keymap/opentui";
import * as keymapReact from "@opentui/keymap/react";

const lines: string[] = [];
const out = (line = "") => lines.push(line);

const corePkg = await Bun.file(require.resolve("@opentui/core/package.json")).json();
out(`@opentui/core ${corePkg.version}`);
out();

const renderableBase = core.Renderable as unknown as abstract new (...args: never[]) => unknown;
out("## @opentui/core: exports named *Renderable");
for (const name of Object.keys(core).sort()) {
  if (!name.endsWith("Renderable")) continue;
  const value = (core as Record<string, unknown>)[name];
  if (typeof value !== "function") {
    out(`${name}  (not a class)`);
    continue;
  }
  const isSub = value === renderableBase || value.prototype instanceof renderableBase;
  out(`${name}${isSub ? "" : "  (not a Renderable subclass)"}`);
}
out();

out("## @opentui/react: JSX elements (component catalogue)");
const catalogue = react.getComponentCatalogue();
const coreNameOf = new Map<unknown, string>();
for (const [name, value] of Object.entries(core)) if (typeof value === "function") coreNameOf.set(value, name);
for (const [element, ctor] of Object.entries(catalogue).sort(([a], [b]) => a.localeCompare(b))) {
  const coreName = coreNameOf.get(ctor);
  out(`<${element}>  ${coreName ?? `${(ctor as { name: string }).name} (from @opentui/react)`}`);
}
out();

out("## @opentui/core: Renderable classes with no JSX element");
const inCatalogue = new Set(Object.values(catalogue));
for (const name of Object.keys(core).sort()) {
  const value = (core as Record<string, unknown>)[name];
  if (typeof value !== "function" || !name.endsWith("Renderable")) continue;
  if (value === renderableBase || !(value.prototype instanceof renderableBase)) continue;
  if (!inCatalogue.has(value as never)) out(name);
}
out();

out("## @opentui/react: hooks");
for (const name of Object.keys(react).sort()) if (/^use[A-Z]/.test(name)) out(name);
out();

out("## @opentui/react: other exports");
for (const name of Object.keys(react).sort()) if (!/^use[A-Z]/.test(name)) out(name);
out();

const keymapModules: [string, object][] = [
  ["@opentui/keymap", keymap],
  ["@opentui/keymap/opentui", keymapOpentui],
  ["@opentui/keymap/react", keymapReact],
  ["@opentui/keymap/addons/opentui", keymapAddons],
  ["@opentui/keymap/extras", keymapExtras],
];
for (const [path, mod] of keymapModules) {
  out(`## ${path}: exports`);
  out(Object.keys(mod).sort().join(", "));
  out();
}

const words = ["tree", "checkbox", "button", "dialog", "modal", "toggle", "radio", "table", "list", "menu"];
out("## @opentui/core and @opentui/react: exports whose name mentions a widget");
for (const word of words) {
  const hits = [...Object.keys(core), ...Object.keys(react)].filter((n) =>
    n.toLowerCase().includes(word),
  );
  out(`${word}: ${hits.length === 0 ? "none" : [...new Set(hits)].sort().join(", ")}`);
}

console.log(lines.join("\n"));
