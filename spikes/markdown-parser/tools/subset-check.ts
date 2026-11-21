/** Checks the examples SUBSET.md states as behaviour. */
import { blocksOf, dumpTokens, parsePage } from "../src/segments"
const show = (md: string) => console.log(JSON.stringify(md).padEnd(44), blocksOf(parsePage(md)).map((b: any) => `${b.kind}${b.level ?? ""}${b.checked !== undefined ? `[${b.checked ? "x" : " "}]` : ""}:${"tokens" in b ? dumpTokens(b.tokens) : b.kind === "table" ? b.header.map((c: any) => c.text).join("|") : (b.lines ?? []).join("⏎")}`).join("  "))
for (const md of ["| a |\n---", "- [ ]", "![](p.png)", "~a~ ~~b~~ ~~~c~~~", "[https://x.y](u)", "a https://x.y/b.", "(www.x.y)", "x;https://x.y", "me@x.io", "x[^1]\n\n[^1]: n", "$x$", "<div>\n::items\n</div>", "> ".repeat(120) + "x", "[a](" + "(".repeat(40) + "x" + ")".repeat(40) + ")", "😀_c_", "a <span\nb>c"]) show(md)
