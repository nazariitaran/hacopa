import { describe, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, expectTokens } from "../spans.ts";

describe("the Dockerfile tokenizer", () => {
  test("a long line of heredocs is read once", () => {
    // Quadratic work on 1 MB runs past the test's timeout.
    const code = `RUN ${"--a ".repeat(125_000)}${"<<A ".repeat(125_000)}`;
    assertValidSpans(code, tokenizeCode("dockerfile", code));
  });

  test("instructions, flags, stages, pairs, ports and exec forms", () => {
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

  test("an instruction runs on over continuations, comments and blank lines", () => {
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

  test("heredocs are scripts under a bare RUN and text elsewhere", () => {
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
});
