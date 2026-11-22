import type { SyntaxStyle } from "@opentui/core";

export function Board({ title, style }: { title: string; style: SyntaxStyle }) {
  return (
    <box flexDirection="column">
      <kit-line text={title} />
      <b>bold</b>
      <code content={title} filetype="ts" syntaxStyle={style} />
    </box>
  );
}
