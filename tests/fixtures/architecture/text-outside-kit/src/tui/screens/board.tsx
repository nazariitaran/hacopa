import type { SyntaxStyle } from "@opentui/core";
import { createElement } from "react";

export function Board({ title, style }: { title: string; style: SyntaxStyle }) {
  return (
    <box flexDirection="column">
      <kit-line text={title} />
      {createElement("kit-page-line", { slot: 0 })}
      <kit-canvas width={4} height={2} />
      <b>bold</b>
      <code content={title} filetype="ts" syntaxStyle={style} />
    </box>
  );
}
