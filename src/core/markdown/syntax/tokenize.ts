// Built-in linear-time syntax tokenizers for fenced code blocks.
import type { CodeFiletype } from "./filetypes.ts";
import { tokenizeCSharp } from "./languages/csharp.ts";
import { tokenizeCss } from "./languages/css.ts";
import { tokenizeDiff } from "./languages/diff.ts";
import { tokenizeDockerfile } from "./languages/dockerfile.ts";
import { tokenizeJava } from "./languages/java.ts";
import { tokenizeJsTs } from "./languages/javascript.ts";
import { tokenizeJson } from "./languages/json.ts";
import { tokenizeLua } from "./languages/lua.ts";
import { tokenizeMarkdown } from "./languages/markdown.ts";
import { tokenizeMarkup } from "./languages/markup.ts";
import { tokenizePhp } from "./languages/php.ts";
import { tokenizePython } from "./languages/python.ts";
import { tokenizeRust } from "./languages/rust.ts";
import { tokenizeSh } from "./languages/shell.ts";
import { tokenizeSql } from "./languages/sql.ts";
import { tokenizeYaml } from "./languages/yaml.ts";
import { tokenizeZig } from "./languages/zig.ts";
import type { TokenSpan } from "./scanner.ts";

export function tokenizeCode(filetype: CodeFiletype, text: string): TokenSpan[] {
  switch (filetype) {
    case "javascript":
      return tokenizeJsTs(text, false, true);
    case "typescript":
      return tokenizeJsTs(text, true, false);
    case "typescriptreact":
      return tokenizeJsTs(text, true, true);
    case "zig":
      return tokenizeZig(text);
    case "markdown":
      return tokenizeMarkdown(text, tokenizeCode);
    case "sh":
      return tokenizeSh(text);
    case "python":
      return tokenizePython(text);
    case "json":
      return tokenizeJson(text);
    case "css":
      return tokenizeCss(text);
    case "html":
      return tokenizeMarkup(text, true);
    case "xml":
      return tokenizeMarkup(text, false);
    case "csharp":
      return tokenizeCSharp(text);
    case "java":
      return tokenizeJava(text);
    case "lua":
      return tokenizeLua(text);
    case "php":
      return tokenizePhp(text);
    case "sql":
      return tokenizeSql(text);
    case "diff":
      return tokenizeDiff(text);
    case "rust":
      return tokenizeRust(text);
    case "yaml":
      return tokenizeYaml(text);
    case "dockerfile":
      return tokenizeDockerfile(text);
  }
}
