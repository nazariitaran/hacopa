import { createElement } from "react";

export function view(body: string) {
  return createElement("markdown", { syntaxStyle: undefined }, body);
}
