import type { SyntaxStyle } from "@opentui/core";
import { createElement } from "react";
import { Text } from "./widgets/text.tsx";

// A comment may name <text> and content={title}.
export function Frame({ title, style }: { title: string; style: SyntaxStyle }) {
  const notes = { content: title };
  return (
    <box title="hacopa">
      <text>{title}</text>
      <markdown content={title} syntaxStyle={style} />
      {createElement("span", null, title)}
      <Text>{notes.content}</Text>
    </box>
  );
}
