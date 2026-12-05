// Fails when a page of the built site links to a page, file or anchor the site does not have.
// usage: bun scripts/check-links.ts <distDir> <base>
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";

const [distArg, baseArg] = process.argv.slice(2);
if (!distArg || !baseArg?.startsWith("/") || !baseArg.endsWith("/")) {
  throw new Error("usage: check-links.ts <distDir> </base/>");
}
const distDir: string = distArg;
const base: string = baseArg;

const pages = [...new Bun.Glob("**/*.html").scanSync({ cwd: distDir })];
const ids = new Map<string, Set<string>>();
const idsOf = (file: string) => {
  let found = ids.get(file);
  if (!found) {
    const html = readFileSync(join(distDir, file), "utf8");
    found = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] as string));
    ids.set(file, found);
  }
  return found;
};

// The file a site path is served from: itself, or the index.html of a folder.
function fileOf(sitePath: string): string | undefined {
  const inDist = decodeURIComponent(sitePath.slice(base.length));
  for (const candidate of [inDist, posix.join(inDist, "index.html")]) {
    const full = join(distDir, candidate);
    if (existsSync(full) && statSync(full).isFile()) return candidate;
  }
  return undefined;
}

const problems: string[] = [];
let checked = 0;
for (const page of pages) {
  const html = readFileSync(join(distDir, page), "utf8");
  const pagePath = `${base}${page.replace(/(^|\/)index\.html$/, "$1")}`;
  for (const match of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    const link = (match[1] as string).replaceAll("&amp;", "&");
    if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith("//")) continue;
    const [pathPart = "", anchor] = link.split("#");
    const target =
      pathPart === "" ? pagePath : posix.resolve(posix.dirname(`${pagePath}x`), pathPart);
    checked++;
    if (!`${target}/`.startsWith(base)) {
      problems.push(`${page}: ${link} is outside ${base}`);
      continue;
    }
    const file = fileOf(target.split("?")[0] as string);
    if (!file) problems.push(`${page}: ${link} leads to no file`);
    else if (anchor && file.endsWith(".html") && !idsOf(file).has(decodeURIComponent(anchor))) {
      problems.push(`${page}: ${link} names no anchor of ${file}`);
    }
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`check-links: ${checked} links in ${pages.length} pages, all found`);
