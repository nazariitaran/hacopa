import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { ICON_NAMES, ICON_SETS, ICONS, NERD_FONT_GLYPHS } from "../../src/core/icons.ts";
import { STATUS_CATEGORIES } from "../../src/core/status.ts";
import { checkContrast, contrastRatio, measureContrast } from "../../src/core/themes/contrast.ts";
import { DARK } from "../../src/core/themes/dark.ts";
import { LIGHT } from "../../src/core/themes/light.ts";
import {
  appliedTheme,
  checkStoredThemeName,
  checkThemeName,
  DEFAULT_THEME,
} from "../../src/core/themes/names.ts";
import { findTheme, THEME_NAMES, THEMES } from "../../src/core/themes/registry.ts";
import {
  COLOUR_TOKENS,
  defineTheme,
  PLAN_CARD_TOKENS,
  STATUS_TOKENS,
} from "../../src/core/themes/tokens.ts";

function refusal(work: () => unknown): HacopaError {
  try {
    work();
  } catch (error) {
    if (error instanceof HacopaError) return error;
    throw error;
  }
  throw new Error("expected a HacopaError");
}

describe("the theme registry", () => {
  test("holds nine themes, each marked dark or light; dark is the default", () => {
    expect(THEMES.map((theme) => [theme.name, theme.kind])).toEqual([
      ["dark", "dark"],
      ["light", "light"],
      ["catppuccin-latte", "light"],
      ["catppuccin-mocha", "dark"],
      ["github-dark", "dark"],
      ["github-light", "light"],
      ["high-contrast-dark", "dark"],
      ["high-contrast-light", "light"],
      ["monokai", "dark"],
    ]);
    expect(findTheme("light")).toBe(LIGHT);
    expect(findTheme("nope")).toBeUndefined();
    expect(DEFAULT_THEME).toBe("dark");
  });

  test("a theme name being set is one of the registry's", () => {
    for (const name of THEME_NAMES) expect(() => checkThemeName(name)).not.toThrow();
    for (const name of ["nope", "Dark", "Monokai", "", " "]) {
      const refused = refusal(() => checkThemeName(name));
      expect(refused.code).toBe("validation");
      expect(refused.message).toBe(
        "theme is one of dark, light, catppuccin-latte, catppuccin-mocha, github-dark, github-light, high-contrast-dark, high-contrast-light, monokai",
      );
      expect(refused.details).toEqual({ rule: "theme-name", values: [...THEME_NAMES] });
    }
  });

  test("a stored theme name only has to be a name", () => {
    expect(() => checkStoredThemeName("from-a-newer-hacopa")).not.toThrow();
    for (const name of ["", " ", "a\nb"]) {
      expect(refusal(() => checkStoredThemeName(name)).details).toEqual({ rule: "theme-name" });
    }
  });

  test("a project theme wins over the user's, and an unset one falls back to it", () => {
    expect(appliedTheme("light", "dark")).toEqual({ theme: LIGHT });
    expect(appliedTheme(undefined, "light")).toEqual({ theme: LIGHT });
    expect(appliedTheme(undefined, undefined)).toEqual({ theme: DARK });
  });

  test("a name no theme has gives the default theme and the name", () => {
    expect(appliedTheme("nope", "light")).toEqual({ theme: DARK, unknownName: "nope" });
  });
});

describe("each theme", () => {
  for (const theme of THEMES) {
    test(`${theme.name} defines every token and nothing else`, () => {
      expect(Object.keys(theme.colours).sort()).toEqual([...COLOUR_TOKENS].sort());
      for (const colour of Object.values(theme.colours)) expect(colour).toMatch(/^#[0-9a-f]{6}$/);
    });

    test(`${theme.name} passes the contrast check`, () => {
      expect(() => checkContrast(theme)).not.toThrow();
    });

    test(`${theme.name} has four different status category colours`, () => {
      const colours = STATUS_CATEGORIES.map((category) => theme.colours[STATUS_TOKENS[category]]);
      expect(new Set(colours).size).toBe(4);
    });

    test(`${theme.name} gives the plan's cards by category, the selected card and a faded card colours distinct from each other and from both lanes`, () => {
      const cards = [
        ...STATUS_CATEGORIES.map((category) => theme.colours[PLAN_CARD_TOKENS[category]]),
        theme.colours.planCardSelected,
        theme.colours.planCardFaded,
        theme.colours.background,
        theme.colours.surface,
      ];
      expect(new Set(cards).size).toBe(cards.length);
    });

    test(`${theme.name} draws the two sides of a trace in two colours`, () => {
      expect(theme.colours.planNeeds).not.toBe(theme.colours.planUnblocks);
    });

    test(`${theme.name} gives ready and blocked distinct colours, and four distinct legend colours`, () => {
      expect(theme.colours.planReady).not.toBe(theme.colours.planBlocked);
      const legend = [
        theme.colours.statusComplete,
        theme.colours.statusStarted,
        theme.colours.planReady,
        theme.colours.planBlocked,
      ];
      expect(new Set(legend).size).toBe(4);
    });

    test(`${theme.name} gives commentHighlight, commentActive, caret, selection, surface and background distinct colours`, () => {
      const surfaces = [
        theme.colours.background,
        theme.colours.surface,
        theme.colours.selection,
        theme.colours.commentHighlight,
        theme.colours.commentActive,
        theme.colours.caret,
      ];
      expect(new Set(surfaces).size).toBe(surfaces.length);
    });
  }
});

describe("the high-contrast themes", () => {
  for (const name of ["high-contrast-dark", "high-contrast-light"]) {
    test(`${name}: text-level pairs at least 7 and the other colours at least 4.5`, () => {
      const theme = findTheme(name);
      if (theme === undefined) throw new Error(`no theme ${name}`);
      const low = measureContrast(theme)
        .map(({ fg, bg, minimum, ratio }) => ({
          pair: `${fg}/${bg}`,
          minimum: minimum >= 4.5 ? 7 : 4.5,
          ratio,
        }))
        .filter(({ ratio, minimum }) => ratio < minimum);
      expect(low).toEqual([]);
    });
  }
});

describe("loading a theme", () => {
  const { focus: _, ...withoutFocus } = DARK.colours;

  test("a theme with a token missing fails, and the error names the token", () => {
    const refused = refusal(() => defineTheme("broken", "dark", withoutFocus));
    expect(refused.message).toBe('the theme "broken" has no colour for "focus"');
    expect(refused.details).toEqual({ rule: "theme-tokens", token: "focus" });
  });

  test("a key that is no token fails, and the error names it", () => {
    const refused = refusal(() =>
      defineTheme("broken", "dark", { ...DARK.colours, link: "#000000" }),
    );
    expect(refused.details).toEqual({ rule: "theme-tokens", token: "link" });
  });

  test("a colour that is not #rrggbb fails, and the error names the token", () => {
    for (const value of ["#fff", "red", "rgb(0, 0, 0)", 0]) {
      const refused = refusal(() =>
        defineTheme("broken", "dark", { ...DARK.colours, text: value }),
      );
      expect(refused.details).toEqual({ rule: "theme-tokens", token: "text" });
    }
  });

  test("colours are kept lowercase", () => {
    expect(defineTheme("upper", "dark", { ...DARK.colours, text: "#ABCDEF" }).colours.text).toBe(
      "#abcdef",
    );
  });
});

describe("the contrast check", () => {
  test("uses the WCAG contrast ratio", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  test("measures text at 4.5, coloured tokens and non-text indicators at 3, syntax colours at 3, background on caret at 4.5, and the plan's colours on its cards and lanes", () => {
    const coloured = [
      "mutedText",
      "accent",
      "focus",
      "error",
      "warning",
      "success",
      "statusBacklog",
      "statusUnstarted",
      "statusStarted",
      "statusComplete",
      "planReady",
      "planBlocked",
    ];
    const backgrounds = ["background", "surface", "selection"];
    const commentBackgrounds = ["commentHighlight", "commentActive"];
    const syntax = COLOUR_TOKENS.filter((token) => token.startsWith("syntax"));
    const categories = ["backlog", "unstarted", "started", "complete"] as const;
    const planCards = {
      backlog: "planCardBacklog",
      unstarted: "planCardUnstarted",
      started: "planCardStarted",
      complete: "planCardComplete",
    };
    const statuses = {
      backlog: "statusBacklog",
      unstarted: "statusUnstarted",
      started: "statusStarted",
      complete: "statusComplete",
    };
    expect(measureContrast(DARK).map(({ fg, bg, minimum }) => `${fg}/${bg}>=${minimum}`)).toEqual([
      ...backgrounds.map((bg) => `text/${bg}>=4.5`),
      ...backgrounds.flatMap((bg) => coloured.map((fg) => `${fg}/${bg}>=3`)),
      ...syntax.map((fg) => `${fg}/surface>=3`),
      ...commentBackgrounds.map((bg) => `text/${bg}>=4.5`),
      ...commentBackgrounds.flatMap((bg) => coloured.map((fg) => `${fg}/${bg}>=3`)),
      ...commentBackgrounds.flatMap((bg) => syntax.map((fg) => `${fg}/${bg}>=3`)),
      "background/caret>=4.5",
      "fieldBorder/background>=3",
      "fieldBorder/surface>=3",
      ...backgrounds.map((bg) => `caret/${bg}>=3`),
      ...commentBackgrounds.map((bg) => `caret/${bg}>=3`),
      ...categories.flatMap((category) => [
        `text/${planCards[category]}>=4.5`,
        `mutedText/${planCards[category]}>=3`,
        `${statuses[category]}/${planCards[category]}>=3`,
        `planNeeds/${planCards[category]}>=3`,
        `planUnblocks/${planCards[category]}>=3`,
      ]),
      "text/planCardSelected>=4.5",
      ...["mutedText", "focus", ...Object.values(statuses), "planNeeds", "planUnblocks"].map(
        (fg) => `${fg}/planCardSelected>=3`,
      ),
      "planFaded/planCardFaded>=3",
      "planFaded/planCardOutside>=3",
      "planNeeds/planCardOutside>=3",
      ...["background", "surface"].flatMap((bg) =>
        ["planFaded", "planNeeds", "planUnblocks"].map((fg) => `${fg}/${bg}>=3`),
      ),
    ]);
  });

  test("a muted text too close to the background fails, and the error names the pair", () => {
    const faint = defineTheme("faint", "dark", { ...DARK.colours, mutedText: "#2a2d34" });
    const refused = refusal(() => checkContrast(faint));
    expect(refused.code).toBe("validation");
    expect(refused.details).toEqual({ rule: "theme-contrast", fg: "mutedText", bg: "background" });
    expect(refused.message).toStartWith(
      'the theme "faint": mutedText on background has a contrast of ',
    );
  });

  test("a muted text too close to the selection fails, though it passes on the background", () => {
    const close = defineTheme("close", "dark", { ...DARK.colours, selection: "#5a5f6a" });
    expect(contrastRatio(close.colours.mutedText, close.colours.background)).toBeGreaterThan(3);
    expect(contrastRatio(close.colours.text, close.colours.selection)).toBeGreaterThan(4.5);
    const refused = refusal(() => checkContrast(close));
    expect(refused.details).toEqual({ rule: "theme-contrast", fg: "mutedText", bg: "selection" });
    expect(refused.message).toStartWith(
      'the theme "close": mutedText on selection has a contrast of ',
    );
  });

  test("a caret too close to the background fails, and the error names the pair", () => {
    const dim = defineTheme("dim", "dark", { ...DARK.colours, caret: "#2a2d34" });
    const refused = refusal(() => checkContrast(dim));
    expect(refused.code).toBe("validation");
    expect(refused.details).toEqual({ rule: "theme-contrast", fg: "background", bg: "caret" });
    expect(refused.message).toStartWith('the theme "dim": background on caret has a contrast of ');
  });

  test("a fieldBorder under 3:1 on background or surface fails, while decorative border stays subtle", () => {
    const subtle = defineTheme("subtle", "dark", { ...DARK.colours, border: "#2a2d34" });
    expect(contrastRatio(subtle.colours.border, subtle.colours.background)).toBeLessThan(3);
    expect(() => checkContrast(subtle)).not.toThrow();

    const faintBg = defineTheme("faint-bg", "dark", { ...DARK.colours, fieldBorder: "#2a2d34" });
    expect(refusal(() => checkContrast(faintBg)).details).toEqual({
      rule: "theme-contrast",
      fg: "fieldBorder",
      bg: "background",
    });

    const faintSurface = defineTheme("faint-surface", "dark", {
      ...DARK.colours,
      fieldBorder: "#646974",
    });
    expect(
      contrastRatio(faintSurface.colours.fieldBorder, DARK.colours.background),
    ).toBeGreaterThan(3);
    expect(refusal(() => checkContrast(faintSurface)).details).toEqual({
      rule: "theme-contrast",
      fg: "fieldBorder",
      bg: "surface",
    });
  });

  test("a caret under 3:1 on selection fails even when background on caret passes 4.5:1", () => {
    const dimCaret = defineTheme("dim-caret", "dark", { ...DARK.colours, caret: "#868b96" });
    expect(contrastRatio(dimCaret.colours.background, dimCaret.colours.caret)).toBeGreaterThan(4.5);
    expect(refusal(() => checkContrast(dimCaret)).details).toEqual({
      rule: "theme-contrast",
      fg: "caret",
      bg: "selection",
    });
  });
});

describe("icon sets", () => {
  test("Unicode and Nerd Font, each with every icon", () => {
    expect(Object.keys(ICONS)).toEqual([...ICON_SETS]);
    for (const set of ICON_SETS) expect(Object.keys(ICONS[set])).toEqual([...ICON_NAMES]);
  });

  test("every icon in both sets is one UTF-16 unit and one cell wide", () => {
    for (const set of ICON_SETS) {
      for (const name of ICON_NAMES) {
        const icon = ICONS[set][name];
        expect({ set, name, length: icon.length, width: Bun.stringWidth(icon) }).toEqual({
          set,
          name,
          length: 1,
          width: 1,
        });
      }
    }
  });

  test("the icons of a set are different from each other", () => {
    for (const set of ICON_SETS) {
      expect(new Set(Object.values(ICONS[set])).size).toBe(ICON_NAMES.length);
    }
  });

  test("each Nerd Font icon is the glyph its name has in Nerd Fonts 3.5.1", () => {
    // Names and code points copied from glyphnames.json of Nerd Fonts 3.5.1.
    const glyphs: Record<string, number> = {
      "nf-cod-issue_draft": 0xebd9,
      "nf-cod-circle_large": 0xebb5,
      "nf-cod-color_mode": 0xeac6,
      "nf-cod-pass_filled": 0xebb3,
      "nf-cod-chevron_right": 0xeab6,
      "nf-cod-triangle_down": 0xeb6e,
      "nf-cod-triangle_right": 0xeb70,
      "nf-cod-arrow_up": 0xeaa1,
      "nf-cod-arrow_down": 0xea9a,
      "nf-cod-check": 0xeab2,
      "nf-cod-warning": 0xea6c,
      "nf-oct-checkbox": 0xf4a7,
      "nf-cod-primitive_square": 0xea72,
      "nf-fa-angles_left": 0xf100,
      "nf-fa-angles_right": 0xf101,
      "nf-cod-folder": 0xea83,
      "nf-cod-folder_opened": 0xeaf7,
      "nf-cod-file": 0xea7b,
      "nf-cod-info": 0xea74,
      "nf-cod-lightbulb": 0xea61,
      "nf-cod-error": 0xea87,
      "nf-cod-circle_filled": 0xea71,
      "nf-cod-milestone": 0xeb20,
      "nf-cod-circle_slash": 0xeabd,
      "nf-cod-play": 0xeb2c,
      "nf-cod-star_full": 0xeb59,
    };
    for (const name of ICON_NAMES) {
      const glyph = NERD_FONT_GLYPHS[name];
      expect({ name, glyph, code: ICONS["nerd-font"][name].codePointAt(0) }).toEqual({
        name,
        glyph,
        code: glyphs[glyph],
      });
    }
  });

  test("every Nerd Font icon is in the private use area, outside the range symbol fonts map to", () => {
    for (const name of ICON_NAMES) {
      const code = ICONS["nerd-font"][name].codePointAt(0) ?? 0;
      expect({
        name,
        privateUse: code >= 0xe000 && code <= 0xf8ff,
        symbolRange: code >= 0xf000 && code <= 0xf0ff,
      }).toEqual({ name, privateUse: true, symbolRange: false });
    }
  });
});
