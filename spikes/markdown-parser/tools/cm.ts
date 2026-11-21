/** Black-box probe: commonmark.js HTML for each argument (\n and \t escapes allowed). */
import { HtmlRenderer, Parser } from "commonmark"
for (const arg of process.argv.slice(2)) {
  const md = arg.replace(/\\n/g, "\n").replace(/\\t/g, "\t")
  console.log(JSON.stringify(md), "=>", JSON.stringify(new HtmlRenderer().render(new Parser().parse(md))))
}
