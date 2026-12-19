import { describe, expect, test } from "bun:test";
import {
  CODE_FILETYPES,
  type CodeFiletype,
  type TokenSpan,
  tokenizeCode,
} from "../../src/core/syntax-highlight.ts";
import { COLOUR_TOKENS, type ColourToken } from "../../src/core/themes/tokens.ts";
import { largeCode } from "../fixtures/code.ts";

const SYNTAX_TOKENS = new Set<string>(COLOUR_TOKENS.filter((t) => t.startsWith("syntax")));

function assertValidSpans(text: string, spans: readonly TokenSpan[]): void {
  let prevEnd = 0;
  let prevToken: ColourToken | undefined;
  for (const span of spans) {
    expect(span.start).toBeGreaterThanOrEqual(prevEnd);
    expect(span.end).toBeGreaterThan(span.start);
    expect(span.end).toBeLessThanOrEqual(text.length);
    expect(SYNTAX_TOKENS.has(span.token)).toBe(true);
    if (span.start === prevEnd && prevToken !== undefined) {
      expect(span.token).not.toBe(prevToken);
    }
    prevEnd = span.end;
    prevToken = span.token;
  }
}

/** Returns the token covering the first occurrence of `needle` in `text`, or undefined if plain. */
function tokenOf(
  text: string,
  spans: readonly TokenSpan[],
  needle: string,
  fromIndex = 0,
): ColourToken | undefined {
  const at = text.indexOf(needle, fromIndex);
  if (at < 0) throw new Error(`"${needle}" not found in sample`);
  const span = spans.find((s) => s.start <= at && s.end >= at + needle.length);
  return span?.token;
}

describe("built-in syntax tokenizers", () => {
  test("sh: shebang, comments, keywords, builtins, variables, strings, flags and heredocs", () => {
    const code = [
      "#!/usr/bin/env bash",
      "# deploy script",
      'export APP_ENV="prod\\n$USER"',
      "greet() {",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: bash parameter expansion literal
      '  printf "hello %s" "${NAME:-world}"',
      "}",
      "if true; then",
      "  echo 42 --json | grep ok",
      "fi",
      'while read line; do echo "$line"; done',
      "until test -f ready; do pwd; done",
      "cat <<EOF",
      "heredoc line with if and 123",
      "EOF",
    ].join("\n");
    const spans = tokenizeCode("sh", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "#!/usr/bin/env bash")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "# deploy script")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "export")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "APP_ENV")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"prod')).toBe("syntaxString");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "USER")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "greet")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "printf")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "NAME")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "if")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "true")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "then")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "echo")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "42")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "--json")).toBe("syntaxParameter");
    expect(tokenOf(code, spans, "|")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "grep")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "ok")).toBeUndefined();
    expect(tokenOf(code, spans, "while")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "read")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "do", code.indexOf("do echo"))).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "done")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "until")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "test")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "-f")).toBe("syntaxParameter");
    expect(tokenOf(code, spans, "do", code.indexOf("do pwd"))).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "pwd")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "done", code.indexOf("pwd; done"))).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "heredoc line with if and 123")).toBe("syntaxString");
    expect(tokenOf(code, spans, "cat")).toBe("syntaxFunction");
  });

  test("sh: number at end of input and flag boundary rules", () => {
    const endNum = "echo 42";
    const endSpans = tokenizeCode("sh", endNum);
    assertValidSpans(endNum, endSpans);
    expect(tokenOf(endNum, endSpans, "42")).toBe("syntaxNumber");

    const mixedNum = "echo 42px";
    const mixedSpans = tokenizeCode("sh", mixedNum);
    assertValidSpans(mixedNum, mixedSpans);
    expect(tokenOf(mixedNum, mixedSpans, "42")).toBeUndefined();

    const flagRules = ["-f arg", "echo -v --all - -1"].join("\n");
    const flagSpans = tokenizeCode("sh", flagRules);
    assertValidSpans(flagRules, flagSpans);
    expect(tokenOf(flagRules, flagSpans, "-f")).toBeUndefined();
    expect(tokenOf(flagRules, flagSpans, "-v")).toBe("syntaxParameter");
    expect(tokenOf(flagRules, flagSpans, "--all")).toBe("syntaxParameter");
    expect(tokenOf(flagRules, flagSpans, " - ", flagRules.indexOf("--all"))).toBeUndefined();
    expect(tokenOf(flagRules, flagSpans, "-1")).toBe("syntaxNumber");
  });

  /** The token of each listed word of `code`, in order, each found after the one before. */
  function tokensOf(code: string, needles: readonly string[]): (ColourToken | undefined)[] {
    const spans = tokenizeCode("sh", code);
    assertValidSpans(code, spans);
    let from = 0;
    return needles.map((needle) => {
      const token = tokenOf(code, spans, needle, from);
      from = code.indexOf(needle, from) + needle.length;
      return token;
    });
  }

  test("sh: the first word of each simple command is a command", () => {
    const code = [
      "hacopa ticket list --json | jq -r .etag && git status || ./run.sh; bun test",
      "etag=$(hacopa ticket show 1 --json)",
      "echo `date +%s` (cd site) &",
      "/usr/bin/env node; . ./env.sh",
    ].join("\n");
    expect(
      tokensOf(code, [
        "hacopa",
        "ticket",
        "list",
        "jq",
        ".etag",
        "git",
        "status",
        "./run.sh",
        "bun",
        "test",
        "hacopa",
        "ticket",
        "echo",
        "`",
        "date",
        "+%s",
        "cd",
        "site",
        "/usr/bin/env",
        "node",
        ".",
        "./env.sh",
      ]),
    ).toEqual([
      "syntaxFunction",
      undefined,
      undefined,
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      "syntaxOperator",
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      undefined,
    ]);
  });

  test("sh: assignments, keywords, negation and prefixes come before the command", () => {
    const code = [
      'FOO=1 BAR="a b" bun run check',
      "if ! grep -q x f; then rm -rf out; fi",
      "while true; do sleep 1; done",
      "sudo make install; env A=1 node app.js; sudo -u root ls",
      "export PATH; local -r name=1",
    ].join("\n");
    expect(
      tokensOf(code, [
        "FOO",
        "1",
        "BAR",
        '"a b"',
        "bun",
        "run",
        "if",
        "!",
        "grep",
        "-q",
        "then",
        "rm",
        "-rf",
        "fi",
        "while",
        "true",
        "do",
        "sleep",
        "done",
        "sudo",
        "make",
        "install",
        "env",
        "A",
        "node",
        "app.js",
        "sudo",
        "-u",
        "root",
        "ls",
        "export",
        "PATH",
        "local",
        "-r",
        "name",
      ]),
    ).toEqual([
      "syntaxProperty",
      "syntaxNumber",
      "syntaxProperty",
      "syntaxString",
      "syntaxFunction",
      undefined,
      "syntaxKeyword",
      "syntaxOperator",
      "syntaxFunction",
      "syntaxParameter",
      "syntaxKeyword",
      "syntaxFunction",
      "syntaxParameter",
      "syntaxKeyword",
      "syntaxKeyword",
      "syntaxNumber",
      "syntaxKeyword",
      "syntaxFunction",
      "syntaxKeyword",
      "syntaxFunction",
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      "syntaxProperty",
      "syntaxFunction",
      undefined,
      "syntaxFunction",
      "syntaxParameter",
      undefined,
      undefined,
      "syntaxKeyword",
      undefined,
      "syntaxKeyword",
      "syntaxParameter",
      "syntaxProperty",
    ]);
  });

  test("sh: flags only where an argument starts, outside quotes and heredocs", () => {
    const code = [
      "cmd - -- -5 -1.5 --title=x -n5 --dry-run a-b --x=-y",
      "printf 'x --y' \"-n not\" | hacopa page write a \\",
      "  --stdin <<'EOF' # exits 2, code: usage",
      "--not-a-flag",
      "EOF",
      "set if then",
    ].join("\n");
    expect(
      tokensOf(code, [
        "cmd",
        " - ",
        "--",
        "-5",
        "-1.5",
        "--title",
        "=",
        "x",
        "-n5",
        "--dry-run",
        "a-b",
        "--x",
        "-y",
        "printf",
        "'x --y'",
        '"-n not"',
        "hacopa",
        "\\\n",
        "--stdin",
        "<<",
        "'EOF'",
        "# exits 2, code: usage",
        "--not-a-flag\n",
        "EOF",
        "set",
        "if",
        "then",
      ]),
    ).toEqual([
      "syntaxFunction",
      undefined,
      undefined,
      "syntaxNumber",
      "syntaxNumber",
      "syntaxParameter",
      "syntaxOperator",
      undefined,
      "syntaxParameter",
      "syntaxParameter",
      undefined,
      "syntaxParameter",
      undefined,
      "syntaxFunction",
      "syntaxString",
      "syntaxString",
      "syntaxFunction",
      "syntaxEscape",
      "syntaxParameter",
      "syntaxOperator",
      "syntaxKeyword",
      "syntaxComment",
      "syntaxString",
      "syntaxKeyword",
      "syntaxKeyword",
      undefined,
      undefined,
    ]);
  });

  test("sh: case patterns, loops, functions and groups", () => {
    const code = [
      'case "$1" in',
      "  start|run) serve --now ;;",
      "  *) echo $(basename $0) ;;",
      "esac",
      "for f in *.md; do wc -l $f; done",
      "greet() { echo hi; }",
      "function deploy { ./run.sh; }",
      "arr=(one two) && (( i++ )) && [[ -f x ]]",
    ].join("\n");
    expect(
      tokensOf(code, [
        "case",
        "in",
        "start",
        "run",
        "serve",
        "--now",
        ";;",
        "*",
        "echo",
        "$(",
        "basename",
        "esac",
        "for",
        "f",
        "in",
        "do",
        "wc",
        "-l",
        "greet",
        "{",
        "echo",
        "}",
        "function",
        "deploy",
        "./run.sh",
        "arr",
        "one",
        "two",
        "((",
        "i",
        "[[",
        "-f",
      ]),
    ).toEqual([
      "syntaxKeyword",
      "syntaxKeyword",
      undefined,
      undefined,
      "syntaxFunction",
      "syntaxParameter",
      "syntaxPunctuation",
      undefined,
      "syntaxFunction",
      "syntaxOperator",
      "syntaxFunction",
      "syntaxKeyword",
      "syntaxKeyword",
      undefined,
      "syntaxKeyword",
      "syntaxKeyword",
      "syntaxFunction",
      "syntaxParameter",
      "syntaxFunction",
      "syntaxPunctuation",
      "syntaxFunction",
      "syntaxPunctuation",
      "syntaxKeyword",
      "syntaxFunction",
      "syntaxFunction",
      "syntaxProperty",
      undefined,
      undefined,
      "syntaxOperator",
      undefined,
      "syntaxOperator",
      "syntaxParameter",
    ]);
  });

  test("sh: arrays hold comments, backquotes and escaped parentheses", () => {
    const code = [
      "arr=(",
      "  one # item (one)",
      "  two",
      ")",
      "ls",
      "b=(`echo )` x) && pwd",
      "c=(foo\\)bar baz) && cd",
    ].join("\n");
    expect(
      tokensOf(code, [
        "# item (one)",
        "two",
        ")",
        "ls",
        "`",
        "echo",
        "`",
        "pwd",
        "\\)",
        "baz",
        "cd",
      ]),
    ).toEqual([
      "syntaxComment",
      undefined,
      "syntaxPunctuation",
      "syntaxFunction",
      "syntaxOperator",
      "syntaxFunction",
      "syntaxOperator",
      "syntaxFunction",
      "syntaxEscape",
      undefined,
      "syntaxFunction",
    ]);
  });

  test("sh: arithmetic closes with one operator, as it opens", () => {
    const code = "(( i++ )); echo $(( i + 1 ))";
    const spans = tokenizeCode("sh", code);
    assertValidSpans(code, spans);
    const closes = spans.filter((span) => code.slice(span.start, span.end).includes(")"));
    expect(closes.map((span) => [code.slice(span.start, span.end), span.token])).toEqual([
      ["))", "syntaxOperator"],
      ["))", "syntaxOperator"],
    ]);
  });

  test("sh: time takes its flags, then the command", () => {
    expect(tokensOf("time -p make -j4", ["time", "-p", "make", "-j4"])).toEqual([
      "syntaxKeyword",
      "syntaxParameter",
      "syntaxFunction",
      "syntaxParameter",
    ]);
    expect(tokensOf("time FOO=1 bun test", ["time", "FOO", "bun", "test"])).toEqual([
      "syntaxKeyword",
      "syntaxProperty",
      "syntaxFunction",
      undefined,
    ]);
  });

  test("sh: unclosed substitutions and quotes end with the text", () => {
    for (const code of [
      "x=$(echo -n",
      "echo `ls -a",
      "a=(b",
      'echo "$(cat <<E',
      "case x in a) b",
    ]) {
      assertValidSpans(code, tokenizeCode("sh", code));
    }
  });

  test("python: decorators, def/class, f-strings, raw/triple strings, comments, numbers and types", () => {
    const code = [
      "# compute total",
      "@dataclass",
      "class Item(BaseModel):",
      "    MAX_COUNT = 1_000",
      '    doc = """multi\\nline"""',
      '    raw = r"\\n"',
      "    def format(self, n: int) -> str:",
      '        return f"count={n + 1} {{ok}}" if True else None',
    ].join("\n");
    const spans = tokenizeCode("python", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "# compute total")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "@dataclass")).toBe("syntaxType");
    expect(tokenOf(code, spans, "class", code.indexOf("class Item"))).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "Item")).toBe("syntaxType");
    expect(tokenOf(code, spans, "BaseModel")).toBe("syntaxType");
    expect(tokenOf(code, spans, "MAX_COUNT")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "1_000")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, 'r"\\n"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "def")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "format")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "self")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "int")).toBe("syntaxType");
    expect(tokenOf(code, spans, "str")).toBe("syntaxType");
    expect(tokenOf(code, spans, "return")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, 'f"count=')).toBe("syntaxString");
    expect(tokenOf(code, spans, "{{")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "True")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "None")).toBe("syntaxNumber");
  });

  test("json: keys vs string values, escapes, numbers, booleans, null and jsonc comments", () => {
    const code = [
      "{",
      "  // config",
      '  "name": "ha\\u0063opa",',
      '  "count": -42.5e2,',
      '  "ok": true,',
      '  "empty": null',
      "}",
    ].join("\n");
    const spans = tokenizeCode("json", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "// config")).toBe("syntaxComment");
    expect(tokenOf(code, spans, '"name"')).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"ha')).toBe("syntaxString");
    expect(tokenOf(code, spans, "\\u0063")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "-42.5e2")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "true")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "null")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "{")).toBe("syntaxPunctuation");
  });

  test("css: comments, at-rules, selectors, properties, units, hex colours and functions", () => {
    const code = [
      "/* layout */",
      "@media (min-width: 768px) {",
      "  .card:hover {",
      "    --gap: 1.5rem;",
      "    display: flex;",
      "    color: #1e1e2e !important;",
      "    width: calc(100% - var(--gap));",
      "  }",
      "}",
    ].join("\n");
    const spans = tokenizeCode("css", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "/* layout */")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "@media")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "768px")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "card")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, ":hover")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "--gap")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "1.5rem")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "display")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "flex")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "#1e1e2e")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "!important")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "calc")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "100%")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "var")).toBe("syntaxFunction");
  });

  test("html: doctype, comments, tags, attributes, entities, embedded style and script safety", () => {
    const code = [
      "<!DOCTYPE html>",
      "<!-- page -->",
      '<div class="hero" data-n=3>',
      "  <style>body { margin: 0px; }</style>",
      "  <script>const ok = a < b && c > d;</script>",
      '  <a href="/a?x=1&amp;y=2">Tom &amp; Jerry</a>',
      "</div>",
    ].join("\n");
    const spans = tokenizeCode("html", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "<!DOCTYPE")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "html")).toBe("syntaxType");
    expect(tokenOf(code, spans, "<!-- page -->")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "div")).toBe("syntaxType");
    expect(tokenOf(code, spans, "class")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"hero"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "margin")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "0px")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "&amp;")).toBe("syntaxEscape");
    // The closing </div> after <script> with `<` inside is still recognised as a tag.
    const closingDiv = code.lastIndexOf("div");
    expect(tokenOf(code, spans, "div", closingDiv)).toBe("syntaxType");
  });

  test("xml: processing instructions, CDATA, namespaced tags, attributes and comments", () => {
    const code = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      "<!-- icon -->",
      '<svg:g xlink:href="x">',
      "  <![CDATA[<raw>&text</raw>]]>",
      "</svg:g>",
    ].join("\n");
    const spans = tokenizeCode("xml", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "<?xml")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "version")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, '"1.0"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "<!-- icon -->")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "svg:g")).toBe("syntaxType");
    expect(tokenOf(code, spans, "xlink:href")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "<![CDATA[")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "<raw>&text</raw>")).toBe("syntaxString");
    expect(tokenOf(code, spans, "]]>")).toBe("syntaxKeyword");
  });

  test("csharp: directives, keywords, types, methods, verbatim and interpolated strings", () => {
    const code = [
      "#nullable enable",
      "using System;",
      "public record User(string Name) {",
      '  public string Greet() => $"Hi {Name}\\n";',
      '  var path = @"C:\\""dir""";',
      "  var n = 42m;",
      "  Console.WriteLine(path.Length);",
      "}",
    ].join("\n");
    const spans = tokenizeCode("csharp", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "#nullable")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "using")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "record")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "User")).toBe("syntaxType");
    expect(tokenOf(code, spans, "string")).toBe("syntaxType");
    expect(tokenOf(code, spans, "Greet")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, '$"Hi ')).toBe("syntaxString");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, '@"C:\\')).toBe("syntaxString");
    expect(tokenOf(code, spans, '""')).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "42m")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "Console")).toBe("syntaxType");
    expect(tokenOf(code, spans, "WriteLine")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "Length")).toBe("syntaxProperty");
  });

  test("java: annotations, keywords, types, constants, methods, text blocks and numbers", () => {
    const code = [
      "/** doc */",
      "public class Greeter {",
      "  private static final int MAX_LEN = 1_000;",
      "  @Override",
      "  public String toString() {",
      '    var msg = """',
      "      hello\\nworld",
      '      """;',
      "    System.out.println(msg);",
      "    return msg;",
      "  }",
      "}",
    ].join("\n");
    const spans = tokenizeCode("java", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "/** doc */")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "public")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "Greeter")).toBe("syntaxType");
    expect(tokenOf(code, spans, "int")).toBe("syntaxType");
    expect(tokenOf(code, spans, "MAX_LEN")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "1_000")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "@Override")).toBe("syntaxType");
    expect(tokenOf(code, spans, "String")).toBe("syntaxType");
    expect(tokenOf(code, spans, "toString")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "println")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "return")).toBe("syntaxKeyword");
  });

  test("lua: line/block comments, long strings, keywords, labels, stdlibs and calls", () => {
    const code = [
      "--[[ block comment ]]",
      "local function add(a, b)",
      '  local s = [=[raw "text"]=]',
      "  ::retry::",
      '  print "ok"',
      "  table.insert(items, a + b)",
      "  return nil ~= a and 0x1.fp+3",
      "end",
    ].join("\n");
    const spans = tokenizeCode("lua", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "--[[ block comment ]]")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "local")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "function")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "add")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, '[=[raw "text"]=]')).toBe("syntaxString");
    expect(tokenOf(code, spans, "retry")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "print")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "table")).toBe("syntaxType");
    expect(tokenOf(code, spans, "insert")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "nil")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "~=")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "0x1.fp+3")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "end")).toBe("syntaxKeyword");
  });

  test("sql: comments, strings, quoted names, dollar quotes, parameters, casts and calls", () => {
    const code = [
      "-- active users",
      "/* block */ SELECT u.id, COUNT(*) AS n, 'it''s', E'a\\nb', \"Select\" FROM users u",
      "LEFT JOIN orders o ON o.user_id = u.id AND o.total >= 10.5 AND [Group] = `from`",
      "WHERE u.email ILIKE $1 AND x = ? AND y = :name AND z = @v AND data->>'k' IS NOT NULL",
      "GROUP BY u.id HAVING n::numeric > 0;",
      "INSERT INTO public.users (id) VALUES (lower(x));",
      "CREATE TABLE t (id INTEGER PRIMARY KEY, name varchar(255) DEFAULT TRUE);",
      "CREATE FUNCTION f() RETURNS int AS $body$ SELECT 1 $body$ LANGUAGE sql;",
    ].join("\n");
    const spans = tokenizeCode("sql", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "-- active users")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "/* block */")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "SELECT")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "id")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "COUNT")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "'it")).toBe("syntaxString");
    expect(tokenOf(code, spans, "''")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "E'a")).toBe("syntaxString");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    // Quoted names stay plain, the keywords inside them included.
    for (const name of ['"Select"', "[Group]", "`from`"]) {
      const at = code.indexOf(name);
      expect(spans.some((s) => s.start < at + name.length && s.end > at)).toBe(false);
    }
    expect(tokenOf(code, spans, "users", code.indexOf("FROM"))).toBeUndefined();
    expect(tokenOf(code, spans, "10.5")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, ">=")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "ILIKE")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "$1")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "?")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, ":name")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "@v")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "->>")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "NULL")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "::")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "numeric")).toBe("syntaxType");
    expect(tokenOf(code, spans, "users", code.indexOf("INSERT"))).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "lower")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "t", code.indexOf("TABLE t") + 6)).toBeUndefined();
    expect(tokenOf(code, spans, "INTEGER")).toBe("syntaxType");
    expect(tokenOf(code, spans, "varchar")).toBe("syntaxType");
    expect(tokenOf(code, spans, "TRUE")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "f", code.indexOf("FUNCTION f") + 9)).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "$body$ SELECT 1 $body$")).toBe("syntaxString");
  });

  test("sql: a bind parameter right after an operator keeps its colour", () => {
    const code = "WHERE a=? AND b=@v AND c=@@version AND d<>?1 AND e->>'k'";
    const spans = tokenizeCode("sql", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "?")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "@v")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "@@version")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "?1")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "<>")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "->>")).toBe("syntaxOperator");
  });

  test("sql: a long line of unclosed brackets is read once", () => {
    // Quadratic work on 1 MB runs past the test's timeout.
    const code = "[a".repeat(500_000);
    const spans = tokenizeCode("sql", code);
    assertValidSpans(code, spans);
  });

  test("dockerfile: a long line of heredocs is read once", () => {
    // Quadratic work on 1 MB runs past the test's timeout.
    const code = `RUN ${"--a ".repeat(125_000)}${"<<A ".repeat(125_000)}`;
    assertValidSpans(code, tokenizeCode("dockerfile", code));
  });

  test("php: tags, attributes, variables, strings, interpolation, heredoc and member calls", () => {
    const code = [
      "<?php",
      "// controller",
      '#[Route("/api")]',
      "class Api {",
      "  public function run(int $id): string {",
      '    $msg = "hi $id\\n";',
      "    $raw = 'it\\'s ok';",
      "    $this->send($msg);",
      "    $doc = <<<EOF",
      "body line",
      "EOF;",
      "    return TRUE ? $raw : null;",
      "  }",
      "}",
      "?>",
    ].join("\n");
    const spans = tokenizeCode("php", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "<?php")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "// controller")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "Route")).toBe("syntaxType");
    expect(tokenOf(code, spans, "class")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "Api")).toBe("syntaxType");
    expect(tokenOf(code, spans, "run")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "int")).toBe("syntaxType");
    expect(tokenOf(code, spans, "$id")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "\\n")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "\\'")).toBe("syntaxEscape");
    expect(tokenOf(code, spans, "$this")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "->")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "send")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "body line")).toBe("syntaxString");
    expect(tokenOf(code, spans, "TRUE")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "null")).toBe("syntaxNumber");
    expect(tokenOf(code, spans, "?>")).toBe("syntaxKeyword");
  });

  test("javascript, typescript and tsx: imports, types, template literals, regexes, decorators and JSX", () => {
    const tsCode = [
      'import { readFile } from "node:fs/promises";',
      "// count lines",
      "@sealed",
      "export async function count(text: string): Promise<number> {",
      "  const re = /\\d+/gi;",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: TS template literal sample
      "  const msg = `n=${text.length + 42n}\\n`;",
      "  return text.split('\\n').length;",
      "}",
    ].join("\n");
    const tsSpans = tokenizeCode("typescript", tsCode);
    assertValidSpans(tsCode, tsSpans);
    expect(tokenOf(tsCode, tsSpans, "import")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, '"node:fs/promises"')).toBe("syntaxString");
    expect(tokenOf(tsCode, tsSpans, "// count lines")).toBe("syntaxComment");
    expect(tokenOf(tsCode, tsSpans, "@sealed")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "export")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, "async")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, "function")).toBe("syntaxKeyword");
    expect(tokenOf(tsCode, tsSpans, "count", tsCode.indexOf("count("))).toBe("syntaxFunction");
    expect(tokenOf(tsCode, tsSpans, "string")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "Promise")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "number")).toBe("syntaxType");
    expect(tokenOf(tsCode, tsSpans, "/\\d+/gi")).toBe("syntaxString");
    expect(tokenOf(tsCode, tsSpans, "42n")).toBe("syntaxNumber");
    expect(tokenOf(tsCode, tsSpans, "split")).toBe("syntaxFunction");
    expect(tokenOf(tsCode, tsSpans, "length")).toBe("syntaxProperty");

    const jsCode = [
      "const ok = true && null;",
      "const list = [...items, greet(item.count)];",
      "const obj = { run: item.send(1) };",
    ].join("\n");
    const jsSpans = tokenizeCode("javascript", jsCode);
    assertValidSpans(jsCode, jsSpans);
    expect(tokenOf(jsCode, jsSpans, "const")).toBe("syntaxKeyword");
    expect(tokenOf(jsCode, jsSpans, "true")).toBe("syntaxNumber");
    expect(tokenOf(jsCode, jsSpans, "null")).toBe("syntaxNumber");
    expect(tokenOf(jsCode, jsSpans, "&&")).toBe("syntaxOperator");
    expect(tokenOf(jsCode, jsSpans, "...")).toBe("syntaxOperator");
    expect(tokenOf(jsCode, jsSpans, "greet")).toBe("syntaxFunction");
    expect(tokenOf(jsCode, jsSpans, "count")).toBe("syntaxProperty");
    expect(tokenOf(jsCode, jsSpans, "send")).toBe("syntaxFunction");
    for (const punct of ["(", ")", "[", "]", "{", "}", ",", ";", ":", "."]) {
      const from = punct === "." ? jsCode.indexOf(".count") : 0;
      expect(tokenOf(jsCode, jsSpans, punct, from)).toBe("syntaxPunctuation");
    }

    const tsxCode = 'const view = <Panel title="hi" count={42}><span /></Panel>;';
    const tsxSpans = tokenizeCode("typescriptreact", tsxCode);
    assertValidSpans(tsxCode, tsxSpans);
    expect(tokenOf(tsxCode, tsxSpans, "Panel")).toBe("syntaxType");
    expect(tokenOf(tsxCode, tsxSpans, "title")).toBe("syntaxProperty");
    expect(tokenOf(tsxCode, tsxSpans, '"hi"')).toBe("syntaxString");
    expect(tokenOf(tsxCode, tsxSpans, "count")).toBe("syntaxProperty");
    expect(tokenOf(tsxCode, tsxSpans, "42")).toBe("syntaxNumber");
    expect(tokenOf(tsxCode, tsxSpans, "span")).toBe("syntaxType");

    // A JSX closing tag resets `afterDot`, so a following identifier is not coloured as a property.
    const tsxReset = "const v = obj.</Panel> tail;";
    const tsxResetSpans = tokenizeCode("typescriptreact", tsxReset);
    assertValidSpans(tsxReset, tsxResetSpans);
    expect(tokenOf(tsxReset, tsxResetSpans, "tail")).toBeUndefined();
  });

  test("zig: comments, builtins, types, multiline strings, keywords, calls, punctuation and numbers", () => {
    const code = [
      "// entry point",
      'const std = @import("std");',
      "pub fn add(a: u32, b: i64) void {",
      "    const raw = \\\\multiline text",
      "    const nums = [2]u32{ 1, 2 };",
      "    const total = compute(a + b, nums[0..1]);",
      "    return std.debug.print(raw, .{42, total});",
      "}",
    ].join("\n");
    const spans = tokenizeCode("zig", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "// entry point")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "const")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "@import")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, '"std"')).toBe("syntaxString");
    expect(tokenOf(code, spans, "pub")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "fn")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "add")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "u32")).toBe("syntaxType");
    expect(tokenOf(code, spans, "i64")).toBe("syntaxType");
    expect(tokenOf(code, spans, "void")).toBe("syntaxType");
    expect(tokenOf(code, spans, "\\\\multiline text")).toBe("syntaxString");
    expect(tokenOf(code, spans, "compute")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "..")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "+")).toBe("syntaxOperator");
    expect(tokenOf(code, spans, "debug")).toBe("syntaxProperty");
    expect(tokenOf(code, spans, "print")).toBe("syntaxFunction");
    expect(tokenOf(code, spans, "42")).toBe("syntaxNumber");
    for (const punct of ["(", ")", "[", "]", "{", "}", ";", ",", ":", "."]) {
      const from = punct === "." ? code.indexOf(".debug") : 0;
      expect(tokenOf(code, spans, punct, from)).toBe("syntaxPunctuation");
    }

    // An unrecognized character resets `expectFunc` and `afterDot`.
    const reset = "fn $ plain\na.#field";
    const resetSpans = tokenizeCode("zig", reset);
    assertValidSpans(reset, resetSpans);
    expect(tokenOf(reset, resetSpans, "plain")).toBeUndefined();
    expect(tokenOf(reset, resetSpans, "field")).toBeUndefined();
  });

  test("markdown: headings, quotes, lists, tasks, inline code, links, directives and nested fences", () => {
    const code = [
      "# Heading",
      "",
      "> quoted note",
      "- [x] see [[Setup]] and [docs](https://example.com) with `code`",
      "::: callout tone=tip",
      "```python",
      "def hi():",
      "    return 1",
      "```",
      ":::",
    ].join("\n");
    const spans = tokenizeCode("markdown", code);
    assertValidSpans(code, spans);
    expect(tokenOf(code, spans, "# Heading")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "> quoted note")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "[x]")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "[[Setup]]")).toBe("syntaxLink");
    expect(tokenOf(code, spans, "https://example.com")).toBe("syntaxLink");
    expect(tokenOf(code, spans, "`code`")).toBe("syntaxString");
    expect(tokenOf(code, spans, "::: callout")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "python")).toBe("syntaxType");
    expect(tokenOf(code, spans, "def")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "return")).toBe("syntaxKeyword");
  });

  test("diff: file headers, hunk headers, inserted, deleted, context and no-newline lines", () => {
    const code = [
      "commit message line",
      "diff --git a/app.sql b/app.sql",
      "index 83db48f..bf269f4 100644",
      "--- a/app.sql",
      "+++ b/app.sql",
      "@@ -1,4 +1,3 @@ create table",
      " select 1;",
      "--- drop note",
      "-delete from t;",
      "+++ insert note",
      "",
      "\\ No newline at end of file",
      "new file mode 100644",
      "@@ hand-written @@",
      "+added\r",
      "-removed",
    ].join("\n");
    const spans = tokenizeCode("diff", code);
    assertValidSpans(code, spans);

    expect(tokenOf(code, spans, "commit message line")).toBeUndefined();
    expect(tokenOf(code, spans, "diff --git a/app.sql b/app.sql")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "index 83db48f..bf269f4 100644")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "--- a/app.sql")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "+++ b/app.sql")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "@@ -1,4 +1,3 @@")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, " create table")).toBeUndefined();
    expect(tokenOf(code, spans, " select 1;")).toBeUndefined();
    // Inside a hunk with sizes, header-like lines are changes.
    expect(tokenOf(code, spans, "--- drop note")).toBe("syntaxDeleted");
    expect(tokenOf(code, spans, "-delete from t;")).toBe("syntaxDeleted");
    expect(tokenOf(code, spans, "+++ insert note")).toBe("syntaxInserted");
    expect(tokenOf(code, spans, "\\ No newline at end of file")).toBe("syntaxComment");
    expect(tokenOf(code, spans, "new file mode 100644")).toBe("syntaxHeading");
    expect(tokenOf(code, spans, "@@ hand-written @@")).toBe("syntaxKeyword");
    expect(tokenOf(code, spans, "+added")).toBe("syntaxInserted");
    expect(tokenOf(code, spans, "-removed")).toBe("syntaxDeleted");
    expect(spans.some((s) => /[\r\n]/.test(code.slice(s.start, s.end)))).toBe(false);
  });

  /** Checks each piece of `code`, in order, each found after the one before; null is plain. */
  function expectTokens(
    filetype: CodeFiletype,
    code: string,
    pieces: readonly (readonly [string, ColourToken | null])[],
  ): void {
    const spans = tokenizeCode(filetype, code);
    assertValidSpans(code, spans);
    let from = 0;
    const found = pieces.map(([piece]) => {
      const at = code.indexOf(piece, from);
      if (at < 0) throw new Error(`"${piece}" not found after ${from}`);
      from = at + piece.length;
      const touching = spans.filter((s) => s.start < from && s.end > at);
      const whole = touching.find((s) => s.start <= at && s.end >= from);
      return [piece, whole?.token ?? (touching.length === 0 ? null : "mixed")];
    });
    expect(found).toEqual(pieces.map(([piece, token]) => [piece, token]));
  }

  test("rust: nested comments, attributes, items, lifetimes, macros and calls", () => {
    const code = [
      "/* outer /* inner */ still */ #![allow(dead_code)]",
      "#[derive(Debug)]",
      "pub struct Parser<'a, T: Display> { input: &'a str, r#type: T }",
      "const MAX_LEN: usize = 10;",
      "macro_rules! sq { ($x:expr) => { $x }; }",
      "async fn parse(&mut self) -> Result<Vec<u8>, Error> {",
      "  'outer: loop { break 'outer; }",
      "  let v = items.iter().collect::<Vec<_>>();",
      '  println!("{}", v.pos); fetch().await?;',
      "  match x { Some(y) if y!=1 => true, _ => Self::new() }",
      "}",
      "union Bits { a: u32 }",
      "a.union(b)",
    ].join("\n");
    expectTokens("rust", code, [
      ["/* outer /* inner */ still */", "syntaxComment"],
      ["allow", "syntaxType"],
      ["dead_code", null],
      ["derive", "syntaxType"],
      ["struct", "syntaxKeyword"],
      ["Parser", "syntaxType"],
      ["'a", "syntaxParameter"],
      ["T", "syntaxType"],
      ["&", "syntaxOperator"],
      ["'a", "syntaxParameter"],
      ["str", "syntaxType"],
      ["r#type", null],
      ["MAX_LEN", "syntaxNumber"],
      ["macro_rules!", "syntaxKeyword"],
      ["sq", "syntaxFunction"],
      ["$x", "syntaxProperty"],
      ["fn", "syntaxKeyword"],
      ["parse", "syntaxFunction"],
      ["->", "syntaxOperator"],
      ["Result", "syntaxType"],
      ["'outer", "syntaxParameter"],
      ["loop", "syntaxKeyword"],
      ["collect", "syntaxFunction"],
      ["println!", "syntaxFunction"],
      ["pos", "syntaxProperty"],
      ["await", "syntaxKeyword"],
      ["Some", "syntaxType"],
      ["y", null],
      ["y", null],
      ["!=", "syntaxOperator"],
      ["true", "syntaxNumber"],
      ["Self", "syntaxType"],
      ["new", "syntaxFunction"],
      ["union", "syntaxKeyword"],
      ["Bits", "syntaxType"],
      ["union", "syntaxFunction"],
    ]);
  });

  test("rust: chars, strings, raw strings and numbers", () => {
    const code = [
      "'x' '\\'' '😀' b'\\n'",
      '"two\\n',
      'lines" r#"raw "q" \\n"# br"\\" after',
      "0xFFu8 1.5e3f32 1_000usize 0..=9 pair.0.1 42",
    ].join("\n");
    expectTokens("rust", code, [
      ["'x'", "syntaxString"],
      ["\\'", "syntaxEscape"],
      ["'😀'", "syntaxString"],
      ["b'", "syntaxString"],
      ["\\n", "syntaxEscape"],
      ['"two', "syntaxString"],
      ["\\n", "syntaxEscape"],
      ['lines"', "syntaxString"],
      ['r#"raw "q" \\n"#', "syntaxString"],
      ['br"\\"', "syntaxString"],
      ["after", null],
      ["0xFFu8", "syntaxNumber"],
      ["1.5e3f32", "syntaxNumber"],
      ["1_000usize", "syntaxNumber"],
      ["0", "syntaxNumber"],
      ["..=", "syntaxOperator"],
      ["9", "syntaxNumber"],
      ["0", "syntaxNumber"],
      [".", "syntaxPunctuation"],
      ["1", "syntaxNumber"],
      ["42", "syntaxNumber"],
    ]);
  });

  test("yaml: keys, scalars, comments, flows, anchors, tags and document marks", () => {
    const code = [
      "%YAML 1.2",
      "---",
      "name: CI build # note",
      "url: http://x.y/a#b",
      "env: {NODE: 20, \"k\":1, on: [push, 'it''s']}",
      "base: &base",
      "  ok: true",
      "  none: ~",
      "  ratio: -1.5e3",
      "  ver: 1.2.3",
      '  "quoted key": "a\\n"',
      "svc:",
      "  <<: *base",
      "  image: !Ref Foo",
      "- -1",
      "- - dash-ed",
      "...",
    ].join("\n");
    expectTokens("yaml", code, [
      ["%YAML 1.2", "syntaxKeyword"],
      ["---", "syntaxPunctuation"],
      ["name", "syntaxProperty"],
      [":", "syntaxPunctuation"],
      ["CI build", "syntaxString"],
      ["# note", "syntaxComment"],
      ["http://x.y/a#b", "syntaxString"],
      ["{", "syntaxPunctuation"],
      ["NODE", "syntaxProperty"],
      ["20", "syntaxNumber"],
      ['"k"', "syntaxProperty"],
      ["1", "syntaxNumber"],
      ["on", "syntaxProperty"],
      ["push", "syntaxString"],
      ["''", "syntaxEscape"],
      ["&base", "syntaxParameter"],
      ["true", "syntaxNumber"],
      ["~", "syntaxNumber"],
      ["-1.5e3", "syntaxNumber"],
      ["1.2.3", "syntaxString"],
      ['"quoted key"', "syntaxProperty"],
      ['"a', "syntaxString"],
      ["\\n", "syntaxEscape"],
      ["<<", "syntaxProperty"],
      ["*base", "syntaxParameter"],
      ["!Ref", "syntaxType"],
      ["Foo", "syntaxString"],
      ["-", "syntaxPunctuation"],
      ["-1", "syntaxNumber"],
      ["-", "syntaxPunctuation"],
      ["-", "syntaxPunctuation"],
      ["dash-ed", "syntaxString"],
      ["...", "syntaxPunctuation"],
    ]);
  });

  test("yaml: a block scalar holds the lines indented past its key or dash", () => {
    const code = [
      "run: |-",
      "  key: value # text",
      "",
      "  - 1",
      "steps:",
      "  - run: >2 # folded",
      "      echo: 1",
      "    with: 2",
      "  - |",
      "   item: 3",
      "  - next: 4",
      "  own:",
      "    |",
      "    body: 5",
      "  last: 6",
      "--- |",
      "top: 7",
      "---",
      "end: 8",
    ].join("\n");
    expectTokens("yaml", code, [
      ["run", "syntaxProperty"],
      ["|-", "syntaxOperator"],
      ["  key: value # text\n\n  - 1", "syntaxString"],
      ["steps", "syntaxProperty"],
      [">2", "syntaxOperator"],
      ["# folded", "syntaxComment"],
      ["echo: 1", "syntaxString"],
      ["with", "syntaxProperty"],
      ["|", "syntaxOperator"],
      ["item: 3", "syntaxString"],
      ["next", "syntaxProperty"],
      ["body: 5", "syntaxString"],
      ["last", "syntaxProperty"],
      ["|", "syntaxOperator"],
      ["top: 7", "syntaxString"],
      ["---", "syntaxPunctuation"],
      ["end", "syntaxProperty"],
    ]);
  });

  test("dockerfile: instructions, flags, stages, pairs, ports and exec forms", () => {
    const code = [
      "# syntax=docker/dockerfile:1",
      "FROM --platform=$BUILDPLATFORM golang:1.22 AS build",
      "ARG VERSION",
      'LABEL org.x.source="https://x" n=3',
      "ENV NAME some value a=b",
      'COPY --from=build ["a b", "/dst"]',
      "EXPOSE 8080/tcp 3000-3005",
      "HEALTHCHECK --interval=30s CMD curl -f http://x || exit 1",
      "onbuild run make -j4",
      'ENTRYPOINT ["/app", "--port"]',
      'RUN [ "$A" = b ] && ls',
      "runs FROM here",
    ].join("\n");
    expectTokens("dockerfile", code, [
      ["# syntax=docker/dockerfile:1", "syntaxComment"],
      ["FROM", "syntaxKeyword"],
      ["--platform", "syntaxParameter"],
      ["BUILDPLATFORM", "syntaxProperty"],
      ["golang:1.22", null],
      ["AS", "syntaxKeyword"],
      ["build", "syntaxType"],
      ["VERSION", "syntaxProperty"],
      ["LABEL", "syntaxKeyword"],
      ["org.x.source", "syntaxProperty"],
      ['"https://x"', "syntaxString"],
      ["3", "syntaxNumber"],
      ["NAME", "syntaxProperty"],
      ["some value a=b", null],
      ["--from", "syntaxParameter"],
      ["[", "syntaxPunctuation"],
      ['"a b"', "syntaxString"],
      ["8080", "syntaxNumber"],
      ["3005", "syntaxNumber"],
      ["--interval", "syntaxParameter"],
      ["30s", "syntaxNumber"],
      ["CMD", "syntaxKeyword"],
      ["curl", "syntaxFunction"],
      ["-f", "syntaxParameter"],
      ["||", "syntaxOperator"],
      ["onbuild", "syntaxKeyword"],
      ["run", "syntaxKeyword"],
      ["make", "syntaxFunction"],
      ["ENTRYPOINT", "syntaxKeyword"],
      ['"--port"', "syntaxString"],
      ["[", "syntaxOperator"],
      ["A", "syntaxProperty"],
      ["ls", "syntaxFunction"],
      ["runs FROM here", null],
    ]);
  });

  test("dockerfile: an instruction runs on over continuations, comments and blank lines", () => {
    const code = [
      "RUN apt-get update && \\",
      "    # the tools",
      "    apt-get install -y \\",
      "  # more",
      "",
      '    curl "a \\',
      '  b" \\  ',
      "    git",
      "USER app",
    ].join("\n");
    expectTokens("dockerfile", code, [
      ["apt-get", "syntaxFunction"],
      ["\\", "syntaxEscape"],
      ["# the tools", "syntaxComment"],
      ["apt-get", "syntaxFunction"],
      ["-y", "syntaxParameter"],
      ["# more", "syntaxComment"],
      ["curl", null],
      ['"a ', "syntaxString"],
      ["\\", "syntaxEscape"],
      ['b"', "syntaxString"],
      ["\\", "syntaxEscape"],
      ["git", null],
      ["USER", "syntaxKeyword"],
    ]);
    const windows = "# escape=`\nRUN dir `\n  C:\\\nUSER app";
    expectTokens("dockerfile", windows, [
      ["dir", "syntaxFunction"],
      ["`", "syntaxEscape"],
      ["USER", "syntaxKeyword"],
    ]);
  });

  test("dockerfile: heredocs are scripts under a bare RUN and text elsewhere", () => {
    const code = [
      "RUN --network=none <<EOF",
      "# setup",
      "ls -a",
      "EOF",
      "RUN <<EOF",
      "#!/usr/bin/env python3",
      "USER = 1",
      "EOF",
      "RUN python3 - <<'PY'",
      "print(1)",
      "PY",
      "COPY <<-EOT /etc/conf",
      "\tkey=1",
      "\tEOT",
      'RUN echo "<<NOT here" <<<NOT',
      "USER app",
    ].join("\n");
    expectTokens("dockerfile", code, [
      ["<<", "syntaxOperator"],
      ["EOF", "syntaxKeyword"],
      ["# setup", "syntaxComment"],
      ["ls", "syntaxFunction"],
      ["-a", "syntaxParameter"],
      ["EOF", "syntaxKeyword"],
      ["RUN", "syntaxKeyword"],
      ["#!/usr/bin/env python3\nUSER = 1", "syntaxString"],
      ["EOF", "syntaxKeyword"],
      ["python3", "syntaxFunction"],
      ["print(1)", "syntaxString"],
      ["PY", "syntaxKeyword"],
      ["<<-", "syntaxOperator"],
      ["EOT", "syntaxKeyword"],
      ["key=1", "syntaxString"],
      ["EOT", "syntaxKeyword"],
      ["USER", "syntaxKeyword"],
    ]);
  });

  test("every tokenizer handles empty, unclosed, hostile-nesting and 50 KB inputs cleanly", () => {
    const hostileInputs = [
      "",
      "   \n\t\n  ",
      '"unclosed string with \\',
      "/* unclosed block comment",
      "<!-- unclosed html comment",
      "--[[ unclosed lua comment",
      `${'f"'.repeat(120)}x${'}"'.repeat(120)}`,
      `${'$"'.repeat(120)}x${'}"'.repeat(120)}`,
      `${'"$('.repeat(120)}x${')"'.repeat(120)}`,
      `${"`${".repeat(120)}x${"}`".repeat(120)}`,
      "<<<EOF\nunterminated heredoc",
      "cat <<EOF\nunterminated heredoc",
      "<style>body { color: #fff;",
      "```python\ndef unclosed():\n    return 1",
      'r##"unclosed raw string"#',
      "key: |",
      "RUN <<EOF\nunterminated heredoc",
      "RUN a \\",
      "ONBUILD ".repeat(120),
    ];
    for (const filetype of CODE_FILETYPES) {
      for (const sample of hostileInputs) {
        const spans = tokenizeCode(filetype, sample);
        assertValidSpans(sample, spans);
      }
    }

    // At 50 KB a tokenizer that does quadratic work runs past the test's timeout.
    for (const filetype of CODE_FILETYPES as readonly CodeFiletype[]) {
      const large = largeCode(filetype, 50_000);
      const spans = tokenizeCode(filetype, large);
      assertValidSpans(large, spans);
      expect(spans.length).toBeGreaterThan(100);
    }
  });
});
