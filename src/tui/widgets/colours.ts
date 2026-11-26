import { parseColor, type RGBA } from "@opentui/core";
import type { ColourToken, ThemeColours } from "../../core/themes/tokens.ts";

const rgbaCache = new WeakMap<ThemeColours, Map<ColourToken, RGBA>>();

/** A token's colour in a theme, parsed once per theme. */
export function colourOf(colours: ThemeColours, token: ColourToken): RGBA {
  let byToken = rgbaCache.get(colours);
  if (byToken === undefined) {
    byToken = new Map();
    rgbaCache.set(colours, byToken);
  }
  let colour = byToken.get(token);
  if (colour === undefined) {
    colour = parseColor(colours[token]);
    byToken.set(token, colour);
  }
  return colour;
}
