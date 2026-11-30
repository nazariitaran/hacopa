import { describe, expect, test } from "bun:test";
import { reanchorThreads } from "../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../src/core/markdown/segments.ts";
import { benchPage } from "../../tests/fixtures/markdown/bench-page.ts";
import { HOSTILE } from "../../tests/fixtures/markdown/hostile.ts";
import { expectWithinBudgets, median, timesOf } from "../budget.ts";

const parseAll = (source: string) => () => segmentsOf(parsePage(source));

describe("speed", () => {
  test("the 1 MB bench page parses, segments included, at a median under 40 ms over 31 runs", () => {
    const source = benchPage(1_000_000);
    expect(source.length).toBeGreaterThan(1_000_000);
    expectWithinBudgets([
      { what: "1 MB bench page", times: timesOf(parseAll(source), 31, 5), budgetMs: 40 },
    ]);
  });

  test("200 anchors with lost hints re-anchor on the 1 MB bench page at a median under 35 ms", () => {
    const segments = segmentsOf(parsePage(benchPage(1_000_000)));
    const lost = (quote: string, detached: boolean) => ({
      segmentKey: "lost",
      start: 0,
      end: quote.length,
      quote,
      prefix: "",
      suffix: "",
      detached,
    });
    const threads = Array.from({ length: 200 }, (_, i) => ({
      id: i + 1,
      anchors: [i % 2 === 0 ? lost("the", false) : lost(`absent ${i} zq`, true)],
    }));
    expectWithinBudgets([
      {
        what: "200 lost anchors on 1 MB",
        times: timesOf(() => reanchorThreads(segments, threads), 7, 2),
        budgetMs: 35,
      },
    ]);
  });

  test("each hostile input parses in under a second", () => {
    const times = HOSTILE.map(([title, source]) => ({
      title,
      ms: timesOf(() => parsePage(source), 1, 0)[0] ?? Number.NaN,
    }));
    const slowest = times.reduce((a, b) => (b.ms > a.ms ? b : a));
    console.log(`slowest hostile input: ${slowest.title}, ${slowest.ms.toFixed(1)} ms`);
    expect(times.filter(({ ms }) => !(ms < 1000))).toEqual([]);
  }, 60_000);

  // Each shape at a size and at four times that size: linear work takes about 4 times as long,
  // quadratic work 16 times. Below a few milliseconds the timer's noise outweighs the shape, so a
  // shape that parses faster than that at 4n is doubled until it does not.
  const LINEAR_BOUND = 8;
  const NOISE_MS = 5;
  const MAX_DOUBLINGS = 6;
  const shapes: [string, (n: number) => string, number][] = [
    ["bench page (bytes)", (n) => benchPage(n), 250_000],
    [
      "list nested n deep (n lines)",
      (n) =>
        Array.from({ length: n }, (_, i) => `${" ".repeat(Math.min(i, 99) * 2)}- x`).join("\n"),
      3_000,
    ],
    ["'[a](' x n", (n) => "[a](".repeat(n), 32_000],
    ["' <!--' x n", (n) => `a${" <!--".repeat(n)}`, 64_000],
    ["'`a' x n", (n) => `\`\`\`${"`a".repeat(n)}`, 64_000],
    ["plain paragraphs x n", (n) => "plain words here\n\n".repeat(n), 12_000],
    ["'*a **b ' x n", (n) => "*a **b ".repeat(n), 25_000],
    ["'::ticket-list' lines x n", (n) => "::ticket-list\n".repeat(n), 16_000],
    ["'- [ ] task' lines x n", (n) => "- [ ] task\n".repeat(n), 12_000],
    ["'> ' quote prefix x n, one line", (n) => `${"> ".repeat(n)}x`, 512_000],
    ["'[' x n then ']'", (n) => `${"[".repeat(n)}a${"]".repeat(n)}`, 128_000],
    ["'[a](b) ' x n after 1000 '['", (n) => "[".repeat(1000) + "[a](b) ".repeat(n), 32_000],
    ["'<a b=\"' x n (raw HTML)", (n) => '<a b="'.repeat(n), 128_000],
    ["'a.' x n then '@'", (n) => `${"a.".repeat(n)}@`, 512_000],
    ["'www.a.b/c) ' x n", (n) => "www.a.b/c) ".repeat(n), 12_000],
    ["table rows x n", (n) => `| a | b |\n|---|---|\n${"| 1 | 2 |\n".repeat(n)}`, 12_000],
    ["'_a ' x n", (n) => "_a ".repeat(n), 96_000],
    [
      "'::: details' x n then ':::' x n",
      (n) => "::: details\n".repeat(n) + ":::\n".repeat(n),
      12_000,
    ],
  ];
  for (const [name, make, start] of shapes) {
    test(`linear: ${name}`, () => {
      let n = start;
      let large = make(4 * n);
      for (let d = 0; d < MAX_DOUBLINGS && median(timesOf(parseAll(large), 3, 1)) < NOISE_MS; d++) {
        n *= 2;
        large = make(4 * n);
      }
      const small = make(n);
      const measure = () => {
        const a = median(timesOf(parseAll(small), 5, 1));
        const b = median(timesOf(parseAll(large), 5, 1));
        return { a, b, ratio: b / a };
      };
      // A noisy pair is likelier than not among 18 shapes, so each shape gets its own second try.
      let m = measure();
      if (m.ratio >= LINEAR_BOUND) m = measure();
      console.log(
        `${name}: n=${n} ${m.a.toFixed(1)} ms, 4n ${m.b.toFixed(1)} ms, x${m.ratio.toFixed(2)}`,
      );
      expect(m.b).toBeGreaterThanOrEqual(NOISE_MS);
      expect(m.ratio).toBeLessThan(LINEAR_BOUND);
    });
  }
});
