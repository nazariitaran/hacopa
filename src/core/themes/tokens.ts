import type { Tone } from "../diagram/scene.ts";
import { HacopaError } from "../errors.ts";
import type { StatusCategory } from "../status.ts";

/** The semantic colour tokens. Every theme gives each one a colour, and nothing else. */
export const COLOUR_TOKENS = [
  "background",
  "surface",
  "codeLabel",
  "border",
  "fieldBorder",
  "text",
  "mutedText",
  "accent",
  "focus",
  "selection",
  "commentHighlight",
  "commentActive",
  "searchMatch",
  "searchActive",
  "caret",
  "statusBacklog",
  "statusUnstarted",
  "statusStarted",
  "statusComplete",
  "error",
  "warning",
  "success",
  "planCardBacklog",
  "planCardUnstarted",
  "planCardStarted",
  "planCardComplete",
  "planCardOutside",
  "planCardFaded",
  "planCardSelected",
  "planFaded",
  "planReady",
  "planBlocked",
  "planNeeds",
  "planUnblocks",
  "diagramFaded",
  "syntaxKeyword",
  "syntaxString",
  "syntaxEscape",
  "syntaxComment",
  "syntaxNumber",
  "syntaxFunction",
  "syntaxType",
  "syntaxProperty",
  "syntaxParameter",
  "syntaxOperator",
  "syntaxPunctuation",
  "syntaxHeading",
  "syntaxLink",
  "syntaxInserted",
  "syntaxDeleted",
  "iconFolder",
  "iconPage",
] as const;
export type ColourToken = (typeof COLOUR_TOKENS)[number];

/** A colour as `#rrggbb`, lowercase. */
export type ThemeColours = { readonly [K in ColourToken]: string };

export const THEME_KINDS = ["dark", "light"] as const;
export type ThemeKind = (typeof THEME_KINDS)[number];

export interface Theme {
  readonly name: string;
  readonly kind: ThemeKind;
  readonly colours: ThemeColours;
}

export const STATUS_TOKENS: { readonly [K in StatusCategory]: ColourToken } = {
  backlog: "statusBacklog",
  unstarted: "statusUnstarted",
  started: "statusStarted",
  complete: "statusComplete",
};

/** A plan card's background by its ticket's status category. */
export const PLAN_CARD_TOKENS: { readonly [K in StatusCategory]: ColourToken } = {
  backlog: "planCardBacklog",
  unstarted: "planCardUnstarted",
  started: "planCardStarted",
  complete: "planCardComplete",
};

/** What a diagram's box, line or text draws in by what it stands for. */
export const DIAGRAM_TONE_TOKENS: { readonly [K in Tone]: ColourToken } = {
  node: "accent",
  terminal: "success",
  decision: "warning",
  store: "accent",
  person: "accent",
  external: "mutedText",
  group: "mutedText",
  note: "mutedText",
  line: "mutedText",
  marker: "text",
};

const HEX = /^#[0-9a-f]{6}$/i;

function isColourToken(key: string): key is ColourToken {
  return (COLOUR_TOKENS as readonly string[]).includes(key);
}

/**
 * Checks a theme's colours against the token list: every token, nothing else, each a `#rrggbb`
 * colour. A refusal names the theme and the token.
 */
export function defineTheme(name: string, kind: ThemeKind, colours: unknown): Theme {
  const rule = "theme-tokens";
  if (typeof colours !== "object" || colours === null || Array.isArray(colours)) {
    throw new HacopaError("validation", `the theme "${name}" is not an object of colours`, {
      rule,
    });
  }
  const given: Record<string, unknown> = { ...colours };
  for (const key of Object.keys(given)) {
    if (!isColourToken(key)) {
      throw new HacopaError("validation", `the theme "${name}" has "${key}", which is no token`, {
        rule,
        token: key,
      });
    }
  }
  const checked: Record<string, string> = {};
  for (const token of COLOUR_TOKENS) {
    const value = given[token];
    if (value === undefined) {
      throw new HacopaError("validation", `the theme "${name}" has no colour for "${token}"`, {
        rule,
        token,
      });
    }
    if (typeof value !== "string" || !HEX.test(value)) {
      throw new HacopaError(
        "validation",
        `the theme "${name}" gives "${token}" no #rrggbb colour`,
        {
          rule,
          token,
        },
      );
    }
    checked[token] = value.toLowerCase();
  }
  return { name, kind, colours: checked as ThemeColours };
}
