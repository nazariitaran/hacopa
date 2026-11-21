# Markdown parser (spike)

The starting point for hacopa's markdown parser. It moves into `core` in the docs milestone, after
review, and its checks become CI tests. Until then it is not part of the build.

- `src/`: the parser (`scan`, `blocks`, `inline`), the segment model (`segments`) and the generated
  entity table (`entities`, from `tools/gen-entities.ts`).
- `SUBSET.md`: the supported markdown, what falls outside it, and the deliberate deviations.
- Checks: CommonMark and GFM spec examples (`test/`), `:::` blocks (`test/`, `directives/`), source
  lines and checkbox ticks (`lines/`), hostile inputs (`hostile/`), differential fuzz against
  `commonmark.js` and `micromark` (`fuzz/`), speed and scaling (`bench/`).
- `shared/pages/`: real pages written with the prototype, used as sample pages.

Run `bun install`, then `./run-all.sh`; outputs go to `results/`.
