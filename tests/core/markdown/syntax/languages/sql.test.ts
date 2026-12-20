import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the SQL tokenizer", () => {
  test("comments, strings, quoted names, dollar quotes, parameters, casts and calls", () => {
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

  test("a bind parameter right after an operator keeps its colour", () => {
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

  test("a long line of unclosed brackets is read once", () => {
    // Quadratic work on 1 MB runs past the test's timeout.
    const code = "[a".repeat(500_000);
    const spans = tokenizeCode("sql", code);
    assertValidSpans(code, spans);
  });
});
