import {
  C_BSLASH,
  C_BTICK,
  C_DOLLAR,
  C_DQUOTE,
  C_EQ,
  C_HASH,
  C_LBRACK,
  C_MINUS,
  C_SLASH,
  C_SQUOTE,
  isAlpha,
  isDigit,
  isIdentPart,
  isIdentStart,
  isWhitespace,
} from "../chars.ts";
import { Scanner, type TokenSpan, words } from "../scanner.ts";
import {
  SH_NO_CLOSER,
  scanShellCommands,
  scanShellDoubleQuote,
  scanShellVariable,
  tokenizeSh,
} from "./shell.ts";

const DOCKER_INSTRUCTIONS = words(
  "add arg cmd copy entrypoint env expose from healthcheck label maintainer onbuild run shell stopsignal user volume workdir",
);

/** Instructions whose words are `NAME=value` pairs, or a name and its value. */
const DOCKER_PAIRS = words("arg env label");

const DOCKER_ESCAPE_DIRECTIVE =
  /^(?:[ \t]*#[ \t]*\w+[ \t]*=.*\n)*?[ \t]*#[ \t]*escape[ \t]*=[ \t]*`/i;
const DOCKER_JSON_ARRAY = /^\[\s*(?:"(?:\\.|[^"\\])*"\s*(?:,\s*"(?:\\.|[^"\\])*"\s*)*)?\]\s*$/;
/** A heredoc's opening, or something quoted or escaped that may hold what looks like one. */
const DOCKER_HEREDOC = /\\.|"(?:\\.|[^"\\])*"|'[^']*'|(?<!\S)\d*<<(-?)(["']?)([A-Za-z_][\w.-]*)\2/g;
const DOCKER_NUMBER = /^\d+(?:\.\d+)?(?:ms|[smh])?$/;

function scanDockerWord(s: Scanner): void {
  const start = s.i;
  let plain = true;
  while (s.i < s.len && !isWhitespace(s.char())) {
    const c = s.char();
    if (c === C_DQUOTE) scanShellDoubleQuote(s);
    else if (c === C_SQUOTE) s.scanQuotedString(c, { multiline: true, escapes: false });
    else if (c === C_DOLLAR) scanShellVariable(s);
    else if (c === C_BSLASH && " \"'$\\".includes(s.text[s.i + 1] ?? "x")) {
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
    } else {
      s.i++;
      continue;
    }
    plain = false;
  }
  const word = plain ? s.text.slice(start, s.i) : "";
  if (DOCKER_NUMBER.test(word) || word === "true" || word === "false") {
    s.emit(start, s.i, "syntaxNumber");
  }
}

/**
 * Scans one instruction, its continuation lines already joined, and returns what it is: for
 * `ONBUILD RUN` and `HEALTHCHECK CMD`, the inner one.
 */
function scanDockerInstruction(s: Scanner): string {
  const skipSpace = () => {
    while (s.i < s.len && isWhitespace(s.char())) s.i++;
  };
  let name = "";
  for (;;) {
    skipSpace();
    const start = s.i;
    while (s.i < s.len && isAlpha(s.char())) s.i++;
    const word = s.text.slice(start, s.i).toLowerCase();
    const known =
      name === "healthcheck" ? word === "cmd" || word === "none" : DOCKER_INSTRUCTIONS.has(word);
    if (!known || (s.i < s.len && !isWhitespace(s.char()))) {
      s.i = start;
      break;
    }
    s.emit(start, s.i, "syntaxKeyword");
    name = word;
    skipSpace();
    while (s.startsWith("--") && isAlpha(s.char(2))) {
      const flag = s.i;
      s.i += 2;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_MINUS)) s.i++;
      s.emit(flag, s.i, "syntaxParameter");
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        scanDockerWord(s);
      }
      skipSpace();
    }
    if (name !== "onbuild" && name !== "healthcheck") break;
  }

  if (s.char() === C_LBRACK && DOCKER_JSON_ARRAY.test(s.text.slice(s.i))) {
    while (s.i < s.len) {
      const c = s.char();
      if (c === C_DQUOTE) s.scanQuotedString(c, { multiline: true });
      else {
        if (!isWhitespace(c)) s.emit(s.i, s.i + 1, "syntaxPunctuation");
        s.i++;
      }
    }
    return name;
  }
  if (name === "run" || name === "cmd" || name === "entrypoint") {
    scanShellCommands(s, 0, SH_NO_CLOSER);
    return name;
  }
  let stageNext = false;
  let pairs = DOCKER_PAIRS.has(name);
  for (let index = 0; ; index++) {
    skipSpace();
    if (s.i >= s.len) return name;
    const start = s.i;
    if (pairs && isIdentStart(s.char())) {
      while (s.i < s.len && (isIdentPart(s.char()) || "-./".includes(s.text[s.i] ?? ""))) s.i++;
      const pair = s.char() === C_EQ;
      if (pair || ((index === 0 || name === "arg") && (s.i >= s.len || isWhitespace(s.char())))) {
        s.emit(start, s.i, "syntaxProperty");
        if (pair) {
          s.emit(s.i, s.i + 1, "syntaxOperator");
          s.i++;
          scanDockerWord(s);
        } else if (name !== "arg") {
          // `ENV NAME value`: the rest of the line is the one value, any `a=b` in it included.
          pairs = false;
        }
        continue;
      }
      s.i = start;
    } else if (pairs && s.char() === C_DQUOTE) {
      // A quoted label name: "com.example.vendor"="ACME"
      scanShellDoubleQuote(s);
      if (s.char() === C_EQ) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
    } else if (name === "from") {
      while (s.i < s.len && !isWhitespace(s.char())) s.i++;
      const word = s.text.slice(start, s.i);
      if (stageNext) {
        s.emit(start, s.i, "syntaxType");
        stageNext = false;
        continue;
      }
      if (index > 0 && word.toLowerCase() === "as") {
        s.emit(start, s.i, "syntaxKeyword");
        stageNext = true;
        continue;
      }
      s.i = start;
    } else if ((name === "copy" || name === "add") && s.startsWith("<<")) {
      s.i += s.char(2) === C_MINUS ? 3 : 2;
      s.emit(start, s.i, "syntaxOperator");
      const delimiter = s.i;
      while (s.i < s.len && !isWhitespace(s.char())) s.i++;
      s.emit(delimiter, s.i, "syntaxKeyword");
      continue;
    } else if (name === "expose" && isDigit(s.char())) {
      while (s.i < s.len && isDigit(s.char())) s.i++;
      s.emit(start, s.i, "syntaxNumber");
      if (s.char() === C_MINUS || s.char() === C_SLASH) s.i++;
      continue;
    }
    scanDockerWord(s);
  }
}

export function tokenizeDockerfile(text: string): TokenSpan[] {
  const s = new Scanner(text);
  const escapeChar = DOCKER_ESCAPE_DIRECTIVE.test(text) ? C_BTICK : C_BSLASH;
  const lineEnd = (from: number) => {
    const nl = text.indexOf("\n", from);
    return nl < 0 ? s.len : nl;
  };

  while (s.i < s.len) {
    // Docker drops an instruction's line continuations, and the comment lines between them, before
    // it reads it. Here spaces take their place, so every offset stays, and `cuts` holds their spans.
    const base = s.i;
    const cuts: TokenSpan[] = [];
    let joined = "";
    let started = false;
    let more = true;
    while (more && s.i < s.len) {
      const start = s.i;
      const end = lineEnd(start);
      s.i = Math.min(end + 1, s.len);
      let first = start;
      while (first < end && isWhitespace(text.charCodeAt(first))) first++;
      if (first === end || text.charCodeAt(first) === C_HASH) {
        if (first < end) cuts.push({ start: first, end, token: "syntaxComment" });
        joined += " ".repeat(s.i - start);
        more = started;
        continue;
      }
      started = true;
      let last = end - 1;
      while (isWhitespace(text.charCodeAt(last))) last--;
      more = text.charCodeAt(last) === escapeChar;
      if (more) {
        cuts.push({ start: last, end: last + 1, token: "syntaxEscape" });
        joined += text.slice(start, last) + " ".repeat(s.i - last);
      } else {
        joined += text.slice(start, end);
      }
    }

    const line = new Scanner(joined);
    const name = scanDockerInstruction(line);
    let cut = 0;
    for (const span of line.spans) {
      let from = base + span.start;
      const to = base + span.end;
      for (let next = cuts[cut]; next !== undefined && next.start < to; next = cuts[++cut]) {
        s.emit(from, next.start, span.token);
        s.emit(next.start, next.end, next.token);
        from = Math.max(from, next.end);
      }
      s.emit(from, to, span.token);
    }
    for (const rest of cuts.slice(cut)) s.emit(rest.start, rest.end, rest.token);

    if (name !== "run" && name !== "copy" && name !== "add") continue;
    const command = joined.trimEnd();
    // `RUN <<EOF` alone runs its body as a script, in the shell unless a `#!` line says otherwise.
    const bareRun = name === "run" && /^\s*(?:onbuild\s+)?run(?:\s+--\S+)*\s+\S+$/i.test(command);
    for (const [opening, dash, , delimiter] of joined.matchAll(DOCKER_HEREDOC)) {
      if (delimiter === undefined) continue;
      const bodyStart = s.i;
      let bodyEnd = s.len;
      let closeEnd = s.len;
      while (s.i < s.len) {
        const start = s.i;
        const end = lineEnd(start);
        s.i = Math.min(end + 1, s.len);
        const content = text.slice(start, end).replace(/\r$/, "");
        if ((dash === "-" ? content.replace(/^\t+/, "") : content) === delimiter) {
          bodyEnd = start;
          closeEnd = start + content.length;
          break;
        }
      }
      const body = text.slice(bodyStart, bodyEnd);
      if (bareRun && command.endsWith(opening) && !/^#!(?!.*sh\b)/.test(body)) {
        for (const span of tokenizeSh(body)) {
          s.emit(bodyStart + span.start, bodyStart + span.end, span.token);
        }
      } else {
        s.emit(bodyStart, bodyEnd, "syntaxString");
      }
      s.emit(bodyEnd, closeEnd, "syntaxKeyword");
    }
  }
  return s.spans;
}
