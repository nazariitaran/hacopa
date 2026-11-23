import { describe, expect, test } from "bun:test";
import { HacopaError } from "../../src/core/errors.ts";
import { ICON_NAMES, ICON_SETS, ICONS, type IconName } from "../../src/core/icons.ts";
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
import { COLOUR_TOKENS, defineTheme, STATUS_TOKENS } from "../../src/core/themes/tokens.ts";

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
  }
});

describe("the high-contrast themes", () => {
  for (const name of ["high-contrast-dark", "high-contrast-light"]) {
    test(`${name}: text at least 7 and the other colours at least 4.5, on background, surface and selection`, () => {
      const theme = findTheme(name);
      if (theme === undefined) throw new Error(`no theme ${name}`);
      const low = measureContrast(theme)
        .map(({ fg, bg, ratio }) => ({
          pair: `${fg}/${bg}`,
          minimum: fg === "text" ? 7 : 4.5,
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

  test("measures text at 4.5 and the other colours at 3, each on background, surface and selection", () => {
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
    ];
    const backgrounds = ["background", "surface", "selection"];
    expect(measureContrast(DARK).map(({ fg, bg, minimum }) => `${fg}/${bg}>=${minimum}`)).toEqual([
      ...backgrounds.map((bg) => `text/${bg}>=4.5`),
      ...backgrounds.flatMap((bg) => coloured.map((fg) => `${fg}/${bg}>=3`)),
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
    };
    const glyphOf: { [K in IconName]: string } = {
      statusBacklog: "nf-cod-issue_draft",
      statusUnstarted: "nf-cod-circle_large",
      statusStarted: "nf-cod-color_mode",
      statusComplete: "nf-cod-pass_filled",
      cursor: "nf-cod-chevron_right",
      expanded: "nf-cod-triangle_down",
      collapsed: "nf-cod-triangle_right",
      sortAscending: "nf-cod-arrow_up",
      sortDescending: "nf-cod-arrow_down",
      check: "nf-cod-check",
      warning: "nf-cod-warning",
      checkboxOn: "nf-oct-checkbox",
      checkboxOff: "nf-cod-primitive_square",
      moreLeft: "nf-fa-angles_left",
      moreRight: "nf-fa-angles_right",
    };
    for (const name of ICON_NAMES) {
      const glyph = glyphOf[name];
      expect({ name, glyph, code: ICONS["nerd-font"][name].codePointAt(0) }).toEqual({
        name,
        glyph,
        code: glyphs[glyph],
      });
    }
  });

  test("no Nerd Font icon is in the range symbol fonts map to", () => {
    for (const name of ICON_NAMES) {
      const code = ICONS["nerd-font"][name].codePointAt(0) ?? 0;
      expect({ name, inSymbolRange: code >= 0xf000 && code <= 0xf0ff }).toEqual({
        name,
        inSymbolRange: false,
      });
    }
  });
});
