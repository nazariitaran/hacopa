import { type BlockSpec, blockSpec, MARKDOWN_CONTENT } from "./block-specs.ts";
import type { ContainerNode, PageNode, ParsedPage } from "./segments.ts";

/** What the block specs refuse; the reader draws what it can of such a block. */
export type BlockRule = "unknown-attribute" | "bad-value" | "missing-attribute" | "misplaced-block";

export interface BlockProblem {
  /** 1-based page line. */
  readonly line: number;
  readonly rule: BlockRule;
  readonly message: string;
}

const names = (list: readonly string[]): string => list.map((name) => `"${name}"`).join(", ");

function attributeProblems(node: PageNode, spec: BlockSpec, out: BlockProblem[]): void {
  if (node.kind === "markdown") return;
  const line = node.line + 1;
  for (const [key, value] of Object.entries(node.attrs)) {
    const attribute = spec.attributes.find((each) => each.name === key);
    if (attribute === undefined) {
      out.push({
        line,
        rule: "unknown-attribute",
        message: `"${node.name}" has no attribute "${key}"`,
      });
      continue;
    }
    const allowed =
      (attribute.values === undefined || attribute.values.includes(value)) &&
      (attribute.allows === undefined || attribute.allows(value));
    if (!allowed) {
      const takes = attribute.values === undefined ? "" : `: it takes ${names(attribute.values)}`;
      out.push({
        line,
        rule: "bad-value",
        message: `${key}="${value}" is not allowed on "${node.name}"${takes}`,
      });
    }
  }
  for (const attribute of spec.attributes) {
    if (attribute.required === true && node.attrs[attribute.name] === undefined) {
      out.push({
        line,
        rule: "missing-attribute",
        message: `"${node.name}" needs ${attribute.name}=${attribute.value}`,
      });
    }
  }
}

/** Whether `node` may stand in `parent` (null at the top of the page), and why not. */
function placement(node: PageNode, parent: ContainerNode | null): string | undefined {
  const name = node.kind === "markdown" ? MARKDOWN_CONTENT : node.name;
  const holds = parent === null ? undefined : blockSpec(parent.name)?.holds;
  if (parent !== null && holds !== undefined && !holds.includes(name)) {
    const what = node.kind === "markdown" ? "markdown" : `"${name}"`;
    return `"${parent.name}" holds only ${names(holds)}, not ${what}`;
  }
  if (node.kind === "markdown") return undefined;
  const within = blockSpec(node.name)?.within;
  if (within !== undefined && (parent === null || !within.includes(parent.name))) {
    return `"${node.name}" stands only in ${names(within)}`;
  }
  return undefined;
}

/**
 * What the block specs refuse in a parsed page, in page order: an attribute a block does not take, a
 * value it does not allow, an attribute it needs and lacks, and a block or markdown where it may not
 * stand. A block with no spec is the parser's to report.
 */
export function checkBlocks(page: ParsedPage): BlockProblem[] {
  const out: BlockProblem[] = [];
  const stack: { node: PageNode; parent: ContainerNode | null }[] = [];
  const push = (nodes: readonly PageNode[], parent: ContainerNode | null) => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      if (node !== undefined) stack.push({ node, parent });
    }
  };
  push(page.nodes, null);
  for (let work = stack.pop(); work !== undefined; work = stack.pop()) {
    const { node, parent } = work;
    const misplaced = placement(node, parent);
    if (misplaced !== undefined) {
      out.push({ line: node.line + 1, rule: "misplaced-block", message: misplaced });
    }
    if (node.kind === "markdown") continue;
    const spec = blockSpec(node.name);
    if (spec !== undefined) attributeProblems(node, spec, out);
    if (node.kind === "container") push(node.children, node);
  }
  return out;
}
