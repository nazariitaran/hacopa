import type { SyntaxStyle } from "@opentui/core";

// A quote or a brace inside a string or a template comes before the content prop.
export function Quotes({ title, style }: { title: string; style: SyntaxStyle }) {
  return (
    <box flexDirection="column">
      <code id={"say \"{\", '{' and `{`"} content={title} filetype="ts" syntaxStyle={style} />
      <markdown id={`x${`}`}y`} content={title} syntaxStyle={style} />
    </box>
  );
}
