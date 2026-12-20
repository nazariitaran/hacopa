import { describe, expect, test } from "bun:test";
import { tokenizeCode } from "../../../../../src/core/markdown/syntax/tokenize.ts";
import { assertValidSpans, tokenOf } from "../spans.ts";

describe("the diff tokenizer", () => {
  test("file headers, hunk headers, inserted, deleted, context and no-newline lines", () => {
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
});
