import type { CodeFiletype } from "../../src/core/markdown/syntax/filetypes.ts";

/** One typical line of each language, repeated to make large inputs. */
const LINES: Record<CodeFiletype, string> = {
  javascript: 'const msg = greet("hello\\nworld", 42) && items.length; // note\n',
  // biome-ignore lint/suspicious/noTemplateCurlyInString: TS template literal sample
  typescript: "export function run(x: number): string { return `v=${x}`; } // note\n",
  typescriptreact: 'const el = <Card title="hi" count={42}><span /></Card>;\n',
  zig: "pub fn add(a: u32) u32 { return std.math.add(a, 42); } // note\n",
  markdown: "# Heading\n- [x] **bold** and `code` with [docs](https://example.com)\n",
  sh: 'if test -f "$FILE"; then echo 42 --json | grep ok; fi # note\n',
  python: 'def run(n: int) -> str: return f"v={n + 1}" if True else "" # note\n',
  json: '{"name": "ha\\u0063opa", "count": 42, "ok": true, "empty": null},\n',
  css: ".card:hover { display: flex; color: #1e1e2e; width: calc(100% - 2px); }\n",
  html: '<div class="hero" data-n="3"><a href="/a?x=1&amp;y=2">Tom &amp; Jerry</a></div>\n',
  xml: '<svg:g xlink:href="x"><!-- icon --><![CDATA[<raw>&text</raw>]]></svg:g>\n',
  csharp: 'public string Greet(int n) => $"Hi {n}\\n" + @"C:\\""dir"""; // note\n',
  java: 'public final String run(int n) { return System.out.format("%d\\n", n); }\n',
  lua: "local function add(a, b) return table.insert(items, a + b) or nil end -- note\n",
  sql: "SELECT u.id, count(*) FROM users u WHERE u.name = 'it''s' AND u.n > $1; -- note\n",
  diff: "@@ -1,2 +1,2 @@ run\n-old line\n+new line\n context\n\\ No newline at end of file\n",
  php: '<?php $msg = "hi $id\\n"; $this->send($msg, 42, TRUE); ?> // note\n',
  rust: "pub fn run<'a>(x: &'a str) -> Vec<u8> { println!(\"{x}\\n\"); x.len() + 42u8 } // note\n",
  yaml: 'service: { image: "app:1\\n", ports: [80, 443], on: true, <<: *base } # note\n',
  dockerfile: 'RUN --mount=type=cache apt-get install -y "$PKG" && echo 42 | grep ok\n',
};

/** Code of the filetype, at least `bytes` long. */
export function largeCode(filetype: CodeFiletype, bytes: number): string {
  const line = LINES[filetype];
  return line.repeat(Math.ceil(bytes / line.length));
}
