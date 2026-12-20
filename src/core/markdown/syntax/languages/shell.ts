import {
  C_AMP,
  C_BSLASH,
  C_BTICK,
  C_CR,
  C_DOLLAR,
  C_DOT,
  C_DQUOTE,
  C_EQ,
  C_GT,
  C_HASH,
  C_LBRACE,
  C_LBRACK,
  C_LF,
  C_LPAREN,
  C_LT,
  C_MINUS,
  C_PLUS,
  C_RBRACE,
  C_RBRACK,
  C_RPAREN,
  C_SEMI,
  C_SQUOTE,
  isAlpha,
  isDigit,
  isIdentPart,
  isIdentStart,
  isSpace,
  isWhitespace,
} from "../chars.ts";
import { MAX_INTERP_DEPTH, Scanner, type TokenSpan, words } from "../scanner.ts";

const SH_KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "case",
  "esac",
  "for",
  "select",
  "while",
  "until",
  "do",
  "done",
  "in",
  "function",
  "time",
  "coproc",
  "return",
  "exit",
  "break",
  "continue",
  "export",
  "local",
  "readonly",
  "declare",
  "typeset",
  "unset",
  "shift",
  "trap",
  "eval",
  "exec",
  "source",
  "set",
  "shopt",
]);

/** Keywords after which the next word starts a command again. */
const SH_COMMAND_KEYWORDS = words("if then else elif while until do coproc");

/** Keywords whose words may be `NAME=value` assignments. */
const SH_DECLARE_KEYWORDS = words("export local readonly declare typeset");

/** Commands that run the word after them as a command: `sudo make`, `env A=1 cmd`. */
const SH_PREFIXES = words("sudo doas env command builtin nohup");

const SH_SPECIAL_VAR = new Set(["?", "$", "!", "#", "@", "*", "-", "0"]);

const SH_WORD_END = "\t\n\r ;|&()<>\"'$`\\";

const isShWordEnd = (c: number) =>
  Number.isNaN(c) || (c < 128 && SH_WORD_END.includes(String.fromCharCode(c)));

/**
 * Where the scanner is in a simple command: at its first word, among its arguments, after a
 * keyword that declares variables, after a prefix such as `sudo`, after `time` (whose flags take
 * no value), in a `case` pattern, or after `function`.
 */
type ShState = "command" | "args" | "declare" | "prefix" | "time" | "pattern" | "funcName";

/** No closing character: the commands run to the end of the text. */
export const SH_NO_CLOSER = -1;

export function scanShellVariable(s: Scanner, depth = 0): void {
  const start = s.i;
  const next = s.char(1);
  if (next === C_LBRACE) {
    s.emit(start, start + 2, "syntaxOperator");
    s.i += 2;
    let braceDepth = 1;
    const varStart = s.i;
    while (s.i < s.len && isIdentPart(s.char())) s.i++;
    if (s.i > varStart) s.emit(varStart, s.i, "syntaxProperty");
    while (s.i < s.len && braceDepth > 0) {
      const c = s.char();
      if (c === C_LBRACE) {
        braceDepth++;
        s.i++;
      } else if (c === C_RBRACE) {
        braceDepth--;
        if (braceDepth === 0) {
          s.emit(s.i, s.i + 1, "syntaxOperator");
          s.i++;
          break;
        }
        s.i++;
      } else if (c === C_DOLLAR && depth < MAX_INTERP_DEPTH) {
        scanShellVariable(s, depth + 1);
      } else if (c === C_DQUOTE && depth < MAX_INTERP_DEPTH) {
        scanShellDoubleQuote(s, depth + 1);
      } else if (c === C_SQUOTE) {
        s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
      } else {
        s.i++;
      }
    }
    return;
  }
  if (next === C_LPAREN) {
    const arith = s.char(2) === C_LPAREN;
    if (!arith && depth < MAX_INTERP_DEPTH) {
      s.emit(start, start + 2, "syntaxOperator");
      s.i += 2;
      scanShellCommands(s, depth + 1, C_RPAREN);
      if (s.char() === C_RPAREN) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
      }
      return;
    }
    const openLen = arith ? 3 : 2;
    s.emit(start, start + openLen, "syntaxOperator");
    s.i += openLen;
    scanShellBalanced(s, depth, arith ? 2 : 1);
    return;
  }
  if (next === C_SQUOTE) {
    // ANSI-C string $'...'
    s.emit(start, start + 1, "syntaxString");
    s.i++;
    s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: true });
    return;
  }
  if (isIdentStart(next)) {
    s.emit(start, start + 1, "syntaxOperator");
    s.i++;
    const nameStart = s.i;
    while (s.i < s.len && isIdentPart(s.char())) s.i++;
    s.emit(nameStart, s.i, "syntaxProperty");
    return;
  }
  if (isDigit(next) || SH_SPECIAL_VAR.has(s.text[s.i + 1] ?? "")) {
    s.emit(start, start + 1, "syntaxOperator");
    s.emit(start + 1, start + 2, "syntaxProperty");
    s.i += 2;
    return;
  }
  s.i++;
}

/**
 * Scans arithmetic up to the `)` that closes `parenDepth` open parentheses, consuming it; after
 * an opening `((`, a closing `))` is one operator like it.
 */
function scanShellBalanced(s: Scanner, depth: number, parenDepth: number): void {
  let open = parenDepth;
  while (s.i < s.len && open > 0) {
    const c = s.char();
    if (c === C_LPAREN) {
      open++;
      s.i++;
    } else if (c === C_RPAREN && open === 2 && parenDepth === 2 && s.char(1) === C_RPAREN) {
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      break;
    } else if (c === C_RPAREN) {
      open--;
      if (open === 0) {
        s.emit(s.i, s.i + 1, "syntaxOperator");
        s.i++;
        break;
      }
      s.i++;
    } else if (c === C_DOLLAR && depth < MAX_INTERP_DEPTH) {
      scanShellVariable(s, depth + 1);
    } else if (c === C_DQUOTE && depth < MAX_INTERP_DEPTH) {
      scanShellDoubleQuote(s, depth + 1);
    } else if (c === C_SQUOTE) {
      s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
    } else if (isDigit(c)) {
      s.scanNumber();
    } else {
      s.i++;
    }
  }
}

export function scanShellDoubleQuote(s: Scanner, depth = 0): void {
  let segStart = s.i;
  s.i++; // opening "
  while (s.i < s.len) {
    const c = s.char();
    if (c === C_DQUOTE) {
      s.i++;
      break;
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      s.emit(segStart, s.i, "syntaxString");
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      segStart = s.i;
      continue;
    }
    if (c === C_DOLLAR && depth < MAX_INTERP_DEPTH) {
      const next = s.char(1);
      if (
        next === C_LBRACE ||
        next === C_LPAREN ||
        isIdentStart(next) ||
        isDigit(next) ||
        SH_SPECIAL_VAR.has(s.text[s.i + 1] ?? "")
      ) {
        s.emit(segStart, s.i, "syntaxString");
        scanShellVariable(s, depth + 1);
        segStart = s.i;
        continue;
      }
    }
    s.i++;
  }
  s.emit(segStart, s.i, "syntaxString");
}

function scanShellBackquote(s: Scanner, depth: number): void {
  if (depth >= MAX_INTERP_DEPTH) {
    s.scanQuotedString(C_BTICK, { multiline: true, escapes: true });
    return;
  }
  s.emit(s.i, s.i + 1, "syntaxOperator");
  s.i++;
  scanShellCommands(s, depth + 1, C_BTICK);
  if (s.char() === C_BTICK) {
    s.emit(s.i, s.i + 1, "syntaxOperator");
    s.i++;
  }
}

function scanShellAssignValue(s: Scanner, depth: number, closer: number): void {
  if (s.char() === C_LPAREN) {
    s.emit(s.i, s.i + 1, "syntaxPunctuation");
    s.i++;
    while (s.i < s.len && s.char() !== C_RPAREN) {
      const c = s.char();
      const prev = s.text.charCodeAt(s.i - 1);
      if (c === C_HASH && (isWhitespace(prev) || prev === C_LPAREN)) s.skipLineComment();
      else if (c === C_DQUOTE) scanShellDoubleQuote(s, depth);
      else if (c === C_SQUOTE) s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
      else if (c === C_DOLLAR) scanShellVariable(s, depth);
      else if (c === C_BTICK) scanShellBackquote(s, depth);
      else if (c === C_BSLASH && s.i + 1 < s.len) {
        s.emit(s.i, s.i + 2, "syntaxEscape");
        s.i += 2;
      } else s.i++;
    }
    if (s.char() === C_RPAREN) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
    }
    return;
  }
  const start = s.i;
  let plain = true;
  while (s.i < s.len) {
    const c = s.char();
    if (c === closer || isWhitespace(c) || (c < 128 && ";|&()<>".includes(s.text[s.i] ?? ""))) {
      break;
    }
    if (c === C_DQUOTE) scanShellDoubleQuote(s, depth);
    else if (c === C_SQUOTE) s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
    else if (c === C_DOLLAR) scanShellVariable(s, depth);
    else if (c === C_BTICK) scanShellBackquote(s, depth);
    else if (c === C_BSLASH && s.i + 1 < s.len) {
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
    } else {
      s.i++;
      continue;
    }
    plain = false;
  }
  if (plain && /^(?:\d+|true|false)$/.test(s.text.slice(start, s.i))) {
    s.emit(start, s.i, "syntaxNumber");
  }
}

function scanShellFuncParens(s: Scanner): boolean {
  let open = s.i;
  while (open < s.len && isSpace(s.text.charCodeAt(open))) open++;
  if (s.text.charCodeAt(open) !== C_LPAREN) return false;
  let close = open + 1;
  while (close < s.len && isSpace(s.text.charCodeAt(close))) close++;
  if (s.text.charCodeAt(close) !== C_RPAREN) return false;
  s.emit(open, open + 1, "syntaxPunctuation");
  s.emit(close, close + 1, "syntaxPunctuation");
  s.i = close + 1;
  return true;
}

function shWordStartsAt(text: string, at: number): boolean {
  if (at === 0) return true;
  const prev = text.charCodeAt(at - 1);
  return (
    isWhitespace(prev) ||
    prev === C_SEMI ||
    prev === 124 /* | */ ||
    prev === C_AMP ||
    prev === C_LPAREN
  );
}

/**
 * Scans shell commands from `s.i` until `closer` (left for the caller) or the end of the text;
 * `$(...)` and backquotes scan their inside with it too.
 */
export function scanShellCommands(s: Scanner, depth: number, closer: number): void {
  const text = s.text;
  let state: ShState = "command";
  let expectIn: "for" | "case" | null = null;
  let caseDepth = 0;
  let parens = 0;
  let pendingHeredoc: { delimiter: string; stripTabs: boolean } | null = null;
  const afterWord = () => {
    if (state === "command" || state === "prefix" || state === "time" || state === "funcName") {
      state = "args";
    }
  };

  while (s.i < s.len) {
    const c = s.char();
    if (c === closer && (closer === C_BTICK || (parens === 0 && state !== "pattern"))) return;
    if (c === C_LF) {
      s.i++;
      if (state !== "pattern") state = "command";
      expectIn = null;
      if (pendingHeredoc !== null) {
        const { delimiter, stripTabs } = pendingHeredoc;
        pendingHeredoc = null;
        const bodyStart = s.i;
        let closed = false;
        while (s.i < s.len) {
          const lineStart = s.i;
          let lineEnd = text.indexOf("\n", s.i);
          if (lineEnd < 0) lineEnd = s.len;
          const rawLine = text.slice(lineStart, lineEnd);
          const check = stripTabs ? rawLine.replace(/^\t+/, "") : rawLine;
          if (check === delimiter) {
            s.emit(bodyStart, lineStart, "syntaxString");
            s.emit(lineStart, lineEnd, "syntaxKeyword");
            s.i = lineEnd < s.len ? lineEnd + 1 : lineEnd;
            closed = true;
            break;
          }
          s.i = lineEnd < s.len ? lineEnd + 1 : lineEnd;
        }
        if (!closed && bodyStart < s.len) {
          s.emit(bodyStart, s.len, "syntaxString");
        }
      }
      continue;
    }
    if (isSpace(c) || c === C_CR) {
      s.i++;
      continue;
    }
    // Comment: '#' when at start or preceded by whitespace / shell delimiter
    if (
      c === C_HASH &&
      (s.i === 0 || isWhitespace(text.charCodeAt(s.i - 1)) || ";|&({".includes(text[s.i - 1] ?? ""))
    ) {
      s.skipLineComment();
      continue;
    }
    if (c === C_SQUOTE) {
      s.scanQuotedString(C_SQUOTE, { multiline: true, escapes: false });
      afterWord();
      continue;
    }
    if (c === C_DQUOTE) {
      scanShellDoubleQuote(s, depth);
      afterWord();
      continue;
    }
    if (c === C_BTICK) {
      scanShellBackquote(s, depth);
      afterWord();
      continue;
    }
    if (c === C_DOLLAR) {
      scanShellVariable(s, depth);
      afterWord();
      continue;
    }
    // Heredoc operator: <<EOF, <<-EOF, <<'EOF', <<"EOF"
    if (c === C_LT && s.char(1) === C_LT && s.char(2) !== C_LT) {
      const opStart = s.i;
      s.i += 2;
      const stripTabs = s.char() === C_MINUS;
      if (stripTabs) s.i++;
      s.emit(opStart, s.i, "syntaxOperator");
      while (s.i < s.len && isSpace(s.char())) s.i++;
      const delimStart = s.i;
      let quote = 0;
      if (s.char() === C_SQUOTE || s.char() === C_DQUOTE) {
        quote = s.char();
        s.i++;
      }
      const nameStart = s.i;
      while (
        s.i < s.len &&
        (quote !== 0
          ? s.char() !== quote
          : !isWhitespace(s.char()) && !";|&()<>".includes(text[s.i] ?? ""))
      ) {
        s.i++;
      }
      const delimiter = text.slice(nameStart, s.i);
      if (quote !== 0 && s.char() === quote) s.i++;
      if (delimiter.length > 0) {
        s.emit(delimStart, s.i, "syntaxKeyword");
        pendingHeredoc = { delimiter, stripTabs };
      }
      afterWord();
      continue;
    }
    // Command separators and operators
    if (c === C_SEMI) {
      const start = s.i;
      s.i++;
      if (s.char() === C_SEMI) {
        s.i++;
        if (s.char() === C_AMP) s.i++;
      } else if (s.char() === C_AMP && caseDepth > 0) {
        s.i++;
      }
      s.emit(start, s.i, "syntaxPunctuation");
      state = s.i - start > 1 && caseDepth > 0 ? "pattern" : "command";
      expectIn = null;
      continue;
    }
    if (c === 124 /* | */ || c === C_AMP) {
      const start = s.i;
      s.i++;
      if (s.char() === c || (c === 124 && s.char() === C_AMP)) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      if (!(state === "pattern" && c === 124 && s.i - start === 1)) state = "command";
      expectIn = null;
      continue;
    }
    if (c === C_LPAREN && s.char(1) === C_LPAREN) {
      s.emit(s.i, s.i + 2, "syntaxOperator");
      s.i += 2;
      scanShellBalanced(s, depth, 2);
      afterWord();
      continue;
    }
    if (c === C_LPAREN || c === C_RPAREN) {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      if (state === "pattern") {
        if (c === C_RPAREN) state = "command";
      } else if (c === C_LPAREN) {
        parens++;
        state = "command";
      } else {
        if (parens > 0) parens--;
        state = "args";
      }
      continue;
    }
    if ((c === C_LBRACE || c === C_RBRACE) && state === "command") {
      s.emit(s.i, s.i + 1, "syntaxPunctuation");
      s.i++;
      if (c === C_RBRACE) state = "args";
      continue;
    }
    if (c === C_LBRACK || c === C_RBRACK) {
      const start = s.i;
      s.i++;
      if (s.char() === c) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      afterWord();
      continue;
    }
    if (c === 33 /* ! */ && state === "command" && (s.i + 1 >= s.len || isWhitespace(s.char(1)))) {
      s.emit(s.i, s.i + 1, "syntaxOperator");
      s.i++;
      continue;
    }
    if (c === C_GT || c === C_LT || c === C_EQ || c === 33 /* ! */) {
      const start = s.i;
      s.i++;
      while (s.i < s.len && ">=<!~&".includes(text[s.i] ?? "") && s.i - start < 3) s.i++;
      s.emit(start, s.i, "syntaxOperator");
      afterWord();
      continue;
    }
    // Standalone number, negative ones included
    if (isDigit(c) || (c === C_MINUS && isDigit(s.char(1)) && shWordStartsAt(text, s.i))) {
      const start = s.i;
      let k = c === C_MINUS ? s.i + 1 : s.i;
      while (k < s.len && isDigit(text.charCodeAt(k))) k++;
      if (text.charCodeAt(k) === C_DOT && isDigit(text.charCodeAt(k + 1))) {
        k++;
        while (k < s.len && isDigit(text.charCodeAt(k))) k++;
      }
      const after = text.charCodeAt(k);
      if (k === s.len || isWhitespace(after) || ";|&()<>]}+-*/,".includes(text[k] ?? "")) {
        s.i = k;
        s.emit(start, s.i, "syntaxNumber");
        afterWord();
        continue;
      }
    }
    // Flags: -f, -rf, --json, --dry-run; not `-` or `--` alone
    if (
      c === C_MINUS &&
      (state === "args" || state === "declare" || state === "prefix" || state === "time") &&
      shWordStartsAt(text, s.i) &&
      (isAlpha(s.char(1)) || (s.char(1) === C_MINUS && isAlpha(s.char(2))))
    ) {
      const start = s.i;
      s.i += 2;
      while (s.i < s.len && (isIdentPart(s.char()) || s.char() === C_MINUS)) s.i++;
      s.emit(start, s.i, "syntaxParameter");
      if (state === "prefix") state = "args";
      continue;
    }
    if (c === C_BSLASH && s.i + 1 < s.len) {
      s.emit(s.i, s.i + 2, "syntaxEscape");
      s.i += 2;
      continue;
    }
    // A word: a command, keyword, assignment, function name or plain argument
    if (state === "time") state = "command";
    const start = s.i;
    if (isIdentStart(c)) {
      s.readIdent();
      const assigns = state === "command" || state === "prefix" || state === "declare";
      const plusEq = s.char() === C_PLUS && s.char(1) === C_EQ;
      if (assigns && (s.char() === C_EQ || plusEq)) {
        s.emit(start, s.i, "syntaxProperty");
        const opLen = plusEq ? 2 : 1;
        s.emit(s.i, s.i + opLen, "syntaxOperator");
        s.i += opLen;
        scanShellAssignValue(s, depth, closer);
        continue;
      }
    }
    while (s.i < s.len && !isShWordEnd(s.char()) && s.char() !== closer) s.i++;
    if (s.i === start) {
      s.i++;
      continue;
    }
    const word = text.slice(start, s.i);
    if (state === "funcName") {
      s.emit(start, s.i, "syntaxFunction");
      scanShellFuncParens(s);
      state = "command";
      continue;
    }
    if (state === "pattern") {
      if (word === "esac") {
        s.emit(start, s.i, "syntaxKeyword");
        if (caseDepth > 0) caseDepth--;
        state = "args";
      }
      continue;
    }
    if (word === "true" || word === "false") {
      s.emit(start, s.i, "syntaxNumber");
      afterWord();
      continue;
    }
    if (state === "args" || state === "declare") {
      if (word === "in" && expectIn !== null) {
        s.emit(start, s.i, "syntaxKeyword");
        if (expectIn === "case") {
          caseDepth++;
          state = "pattern";
        }
        expectIn = null;
      }
      continue;
    }
    if (c === C_MINUS) {
      state = "args";
      continue;
    }
    if (state === "command" && SH_KEYWORDS.has(word)) {
      s.emit(start, s.i, "syntaxKeyword");
      if (SH_COMMAND_KEYWORDS.has(word)) state = "command";
      else if (SH_DECLARE_KEYWORDS.has(word)) state = "declare";
      else if (word === "exec") state = "prefix";
      else if (word === "time") state = "time";
      else if (word === "function") state = "funcName";
      else {
        state = "args";
        if (word === "for" || word === "select") expectIn = "for";
        else if (word === "case") expectIn = "case";
        else if (word === "esac" && caseDepth > 0) caseDepth--;
      }
      continue;
    }
    s.emit(start, s.i, "syntaxFunction");
    if (state === "command" && scanShellFuncParens(s)) continue;
    state = SH_PREFIXES.has(word) ? "prefix" : "args";
  }
}

export function tokenizeSh(text: string): TokenSpan[] {
  const s = new Scanner(text);
  scanShellCommands(s, 0, SH_NO_CLOSER);
  return s.spans;
}
