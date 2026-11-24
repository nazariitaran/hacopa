import type { SyntaxStyle, TreeSitterClient } from "@opentui/core";
import { createElement } from "react";

// OpenTUI's <code> draws its text with or without a content prop, and with any client.
export function Snippet({ style, client }: { style: SyntaxStyle; client: TreeSitterClient }) {
  return (
    <box flexDirection="column">
      <code filetype="typescript" syntaxStyle={style} treeSitterClient={client} />
      {createElement("code", { filetype: "zig", syntaxStyle: style })}
    </box>
  );
}
