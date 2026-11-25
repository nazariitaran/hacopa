import { describe, expect, test } from "bun:test";
import { type CapturedFrame, rgbToHex } from "@opentui/core";
import {
  createGalleryFocus,
  createGalleryPage,
  Gallery,
} from "../../../scripts/widget-gallery.tsx";
import { ICONS } from "../../../src/core/icons.ts";
import { THEMES } from "../../../src/core/themes/registry.ts";
import { COLOUR_TOKENS, type Theme } from "../../../src/core/themes/tokens.ts";
import { rendererColours } from "../../../src/tui/theme.tsx";
import { mountPerTest, step } from "../render.ts";
import { inKit, strayColours } from "./helpers.tsx";

const mount = mountPerTest();

/** The tokens a colour is in the theme, joined with `|`, or the colour itself when it is none. */
function namer(theme: Theme): (colour: string) => string {
  return (colour) => {
    const tokens = COLOUR_TOKENS.filter((token) => theme.colours[token] === colour);
    return tokens.length === 0 ? colour : tokens.join("|");
  };
}

/**
 * The frame as a person reads it in a diff: the theme's colours, then each row's text with its runs
 * of colour named by token. A run of blank cells has only a background.
 */
function describeFrame(frame: CapturedFrame, theme: Theme): string {
  const name = namer(theme);
  const out = [`${theme.name} (${theme.kind})`];
  for (const token of COLOUR_TOKENS) out.push(`  ${token} ${theme.colours[token]}`);
  for (const [row, line] of frame.lines.entries()) {
    out.push(`${String(row).padStart(2)} ${line.spans.map((span) => span.text).join("")}`);
    const runs: { colour: string; text: string }[] = [];
    for (const span of line.spans) {
      const bg = name(rgbToHex(span.bg));
      const colour = span.text.trim() === "" ? `on ${bg}` : `${name(rgbToHex(span.fg))} on ${bg}`;
      const last = runs.at(-1);
      if (last?.colour === colour) last.text += span.text;
      else runs.push({ colour, text: span.text });
    }
    for (const run of runs) out.push(`     ${run.colour}: ${JSON.stringify(run.text)}`);
  }
  return out.join("\n");
}

describe("the widget gallery", () => {
  for (const theme of THEMES) {
    test(`in the ${theme.name} theme`, async () => {
      const look = { theme, icons: ICONS.unicode };
      const setup = await mount(inKit(<Gallery focus={createGalleryFocus("list")} />, look), {
        width: 100,
        height: 41,
        ...rendererColours(look),
      });
      await step(setup);
      expect(describeFrame(setup.captureSpans(), theme)).toMatchSnapshot();
    });
  }
});

for (const [page, title] of [
  ["markdown", "markdown page"],
  ["blocks", "layout blocks page"],
  ["ticket-blocks", "ticket blocks page"],
] as const) {
  describe(`the gallery's ${title}`, () => {
    for (const theme of THEMES) {
      test(`in the ${theme.name} theme, every colour a token of the theme`, async () => {
        const look = { theme, icons: ICONS.unicode };
        const gallery = (
          <Gallery focus={createGalleryFocus("list")} pages={createGalleryPage(page)} />
        );
        const setup = await mount(inKit(gallery, look), {
          width: 100,
          height: 46,
          ...rendererColours(look),
        });
        await step(setup);
        const frame = setup.captureSpans();
        expect(strayColours(frame, theme)).toEqual([]);
        expect(describeFrame(frame, theme)).toMatchSnapshot();
      });
    }
  });
}
