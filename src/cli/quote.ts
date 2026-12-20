import type { PageThreadAnchor } from "../core/entities/comment.ts";
import { HacopaError } from "../core/errors.ts";
import type { QuoteMatch } from "../core/markdown/anchors.ts";
import { counted } from "./output.ts";

function quoteError(match: Exclude<QuoteMatch, { readonly kind: "matched" }>): HacopaError {
  switch (match.kind) {
    case "empty":
      return new HacopaError("validation", "a quote cannot be empty", { rule: "comment-quote" });
    case "cross-block":
      return new HacopaError("validation", "a quote must stay within one block", {
        rule: "quote-cross-block",
      });
    case "not-found":
      if (match.hint !== undefined) {
        return new HacopaError(
          "validation",
          `quote not found on page; try the drawn text: ${match.hint}`,
          { rule: "quote-not-found", hint: match.hint },
        );
      }
      return new HacopaError("validation", "quote not found on page", { rule: "quote-not-found" });
    case "ambiguous": {
      const occurrences = match.occurrences.map((occ) => ({
        occurrence: occ.occurrence,
        ...(occ.line === undefined ? {} : { line: occ.line + 1 }),
        prefix: occ.anchor.prefix,
        quote: occ.anchor.quote,
        suffix: occ.anchor.suffix,
      }));
      const listed = match.occurrences
        .map((occ) => {
          const where = occ.line === undefined ? "" : `line ${occ.line + 1} `;
          return `${occ.occurrence}: ${where}"${occ.anchor.prefix}[${occ.anchor.quote}]${occ.anchor.suffix}"`;
        })
        .join("; ");
      return new HacopaError(
        "validation",
        `quote appears ${match.occurrences.length} times; pass --occurrence <n> (1..${match.occurrences.length}): ${listed}`,
        { rule: "quote-ambiguous", occurrences },
      );
    }
    case "bad-occurrence":
      return new HacopaError(
        "validation",
        `--occurrence ${match.occurrence} is out of range; quote appears ${counted(match.count, "time")}`,
        { rule: "quote-occurrence", occurrence: match.occurrence, count: match.count },
      );
  }
}

/** The parser loads only here, so the other comment commands do without it. */
export async function quoteAnchor(
  body: string | null,
  quote: string,
  occurrence: number | undefined,
): Promise<PageThreadAnchor> {
  const [{ parsePage, segmentsOf }, { matchQuote }] = await Promise.all([
    import("../core/markdown/segments.ts"),
    import("../core/markdown/anchors.ts"),
  ]);
  const segments = body === null || body === "" ? [] : segmentsOf(parsePage(body));
  const match = matchQuote(segments, quote, occurrence);
  if (match.kind !== "matched") throw quoteError(match);
  return match.occurrence.anchor;
}
