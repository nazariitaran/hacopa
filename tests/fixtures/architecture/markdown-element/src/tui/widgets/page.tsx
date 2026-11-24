import type { SyntaxStyle } from "@opentui/core";

// Inside the widget kit, where text may be drawn, the markdown element is still refused.
export function Page({ body, style }: { body: string; style: SyntaxStyle }) {
  return <markdown content={body} syntaxStyle={style} />;
}
