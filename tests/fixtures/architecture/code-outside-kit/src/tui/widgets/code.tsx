import type { SyntaxStyle } from "@opentui/core";

// The kit may draw a <code>.
export function Code({ text, style }: { text: string; style: SyntaxStyle }) {
  return <code content={text} filetype="typescript" syntaxStyle={style} />;
}
