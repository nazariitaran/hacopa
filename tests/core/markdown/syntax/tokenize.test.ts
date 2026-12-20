import { describe, expect, test } from "bun:test";
import {
  CODE_FILETYPES,
  type CodeFiletype,
} from "../../../../src/core/markdown/syntax/filetypes.ts";
import { tokenizeCode } from "../../../../src/core/markdown/syntax/tokenize.ts";
import { largeCode } from "../../../fixtures/code.ts";
import { assertValidSpans } from "./spans.ts";

describe("built-in syntax tokenizers", () => {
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
