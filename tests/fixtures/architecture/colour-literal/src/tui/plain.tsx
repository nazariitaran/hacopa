import { RGBA } from "@opentui/core";

// A comment may name #ffffff and rgb(0, 0, 0).
export const marks = ["#", "# Heading", "#tag", "#12", "#12345", "#zzz", "#1234567"];
export const token = { colour: "accent", titleColor: "mutedText" };

export function Plain({ text }: { text: string }) {
  const fromTheme = RGBA.fromHex(text);
  return <box backgroundColor={fromTheme} title="#hashtag" />;
}
