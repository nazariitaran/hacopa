/** Black-box probe: micromark (CommonMark) and commonmark.js HTML side by side; --gfm adds micromark-extension-gfm. */
import { micromark } from "micromark"
import { gfm, gfmHtml } from "micromark-extension-gfm"
import { HtmlRenderer, Parser } from "commonmark"
import { toHtml } from "../test/html"
const useGfm = process.argv.includes("--gfm")
for (const arg of process.argv.slice(2).filter((a) => a !== "--gfm")) {
  const md = arg.replace(/\\n/g, "\n").replace(/\\t/g, "\t")
  console.log(JSON.stringify(md))
  console.log("  micromark    ", JSON.stringify(useGfm ? micromark(md, { allowDangerousHtml: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] }) : micromark(md, { allowDangerousHtml: true })))
  console.log("  commonmark.js", JSON.stringify(new HtmlRenderer().render(new Parser().parse(md))))
  console.log("  ours         ", JSON.stringify(toHtml(md, { gfm: useGfm })))
}
