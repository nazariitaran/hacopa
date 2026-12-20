import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import type { ColourToken } from "../../../../../src/core/themes/tokens.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the shell tokenizer", () => {
  test("shebang, comments, keywords, builtins, variables, strings, flags and heredocs", () => {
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

  test("number at end of input and flag boundary rules", () => {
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

  test("the first word of each simple command is a command", () => {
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

  test("assignments, keywords, negation and prefixes come before the command", () => {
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

  test("flags only where an argument starts, outside quotes and heredocs", () => {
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

  test("case patterns, loops, functions and groups", () => {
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

  test("arrays hold comments, backquotes and escaped parentheses", () => {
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

  test("arithmetic closes with one operator, as it opens", () => {
    const code = "(( i++ )); echo $(( i + 1 ))";
    const spans = tokenizeCode("sh", code);
    assertValidSpans(code, spans);
    const closes = spans.filter((span) => code.slice(span.start, span.end).includes(")"));
    expect(closes.map((span) => [code.slice(span.start, span.end), span.token])).toEqual([
      ["))", "syntaxOperator"],
      ["))", "syntaxOperator"],
    ]);
  });

  test("time takes its flags, then the command", () => {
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

  test("unclosed substitutions and quotes end with the text", () => {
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
});
