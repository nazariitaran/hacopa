// The parts of commonmark.js and its spec package that the markdown tests use; neither ships types.

declare module "commonmark" {
  export interface Node {
    readonly type: string;
    readonly sourcepos: [[number, number], [number, number]];
    readonly firstChild: Node | null;
    walker(): NodeWalker;
  }
  export interface NodeWalker {
    next(): { entering: boolean; node: Node } | null;
  }
  export class Parser {
    parse(input: string): Node;
  }
  export class HtmlRenderer {
    render(root: Node): string;
  }
}

declare module "commonmark-spec" {
  export const tests: readonly {
    readonly markdown: string;
    readonly html: string;
    readonly section: string;
    readonly number: number;
  }[];
}
