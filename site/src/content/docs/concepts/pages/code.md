---
title: Code blocks
description: "Fenced code, highlighted in the TUI for common languages and diffs."
sidebar:
  order: 5
---

Code goes in a fence of three or more backticks or tildes, or is indented by four spaces or a tab. A fence names its language after the opening backticks, and the TUI colours the code of the languages it knows, with the language's name above the block.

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

## Languages

The names a fence can give, in any case:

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
| Zig | `zig` |
| Markdown | `md`, `markdown` |
| Diff | `diff`, `patch` |

A diff colours added and removed lines, hunk headers and file headers. A fence of any other language, a fence with no language, and indented code show plain, as does a block longer than 100,000 characters.

Highlighting is built into hacopa: it needs no parser download, writes nothing to disk, and colours the page's first frame. The colours come from the theme; see [settings and themes](../../../getting-started/settings-and-themes/).

A `mermaid` fence is drawn as a diagram instead; see [diagrams](../diagrams/).
