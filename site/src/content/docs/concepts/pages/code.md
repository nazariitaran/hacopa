---
title: Code blocks
description: "Fenced code, highlighted in the TUI for common languages and diffs."
sidebar:
  order: 5
---

Write code inside a fence of three or more backticks or tildes, or indent it by four spaces or a tab. When you put a supported language name after the opening fence, the TUI labels the block with that language and highlights its syntax.

````hacopa
```ts
export async function runCheck(check: Check): Promise<Result> {
  const started = performance.now();
  // A check that times out counts as down.
  const response = await probe(check.url, check.timeoutMs);
  return { ok: response.ok, ms: performance.now() - started };
}
```

```diff
@@ -12,3 +12,4 @@ retries: 3
-backoff: fixed
+backoff: exponential
+maxDelay: 2m
```
````

![A TypeScript block and a diff block in the reader](../../../../../../assets/site/code.png)

## Supported languages

Fence language names are matched ignoring case:

| Language | Fence names |
| --- | --- |
| JavaScript | `js`, `jsx`, `mjs`, `cjs`, `javascript` |
| TypeScript | `ts`, `mts`, `cts`, `typescript`, `tsx` |
| Shell | `sh`, `bash`, `zsh`, `shell` |
| Python | `python`, `py` |
| JSON | `json`, `jsonc` |
| CSS | `css` |
| HTML and XML | `html`, `htm`, `xml`, `svg` |
| C# | `c#`, `cs`, `csharp` |
| Java | `java` |
| Lua | `lua` |
| PHP | `php` |
| SQL | `sql` |
| Rust | `rust`, `rs` |
| YAML | `yaml`, `yml` |
| Dockerfile | `dockerfile`, `docker`, `containerfile` |
| Zig | `zig` |
| Markdown | `md`, `markdown` |
| Diff | `diff`, `patch` |

Diff fences highlight added and removed lines, hunk headers, and file headers. Fences with an unknown or omitted language, indented code blocks, and any block longer than 100,000 characters display as plain unhighlighted code.

Syntax highlighting is built directly into hacopa with zero external parser downloads or disk caches, so highlighted code renders on the page's very first frame. All syntax colours follow your active theme, configured in [settings and themes](../../../getting-started/settings-and-themes/).

Fences marked `mermaid` are rendered as box-drawing [diagrams](../diagrams/) rather than code blocks.
