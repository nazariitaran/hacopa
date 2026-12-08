import type { MouseEvent } from "@opentui/core";
import { type ReactNode, useMemo, useRef } from "react";
import type { ColourToken } from "../../core/themes/tokens.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { TREE_LAYER } from "./commands.ts";
import { lineWidth, type WrappedLines, wrapLines } from "./cut.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { MARK_WIDTH, type RowKey, type RowsProps, RowsView, useCursorIndex } from "./rows.tsx";
import { Line } from "./text.tsx";

export interface TreeNode {
  readonly key: RowKey;
  /** 0 for a top node; a node's children follow it, one deeper. */
  readonly depth: number;
  /** Optional leading icon drawn before the label on line 1, with wrapped lines indented past it. */
  readonly icon?: string;
  /** The icon's colour; the label's when not given. */
  readonly iconColour?: ColourToken;
  readonly label: string;
  /** Optional muted badge drawn at the right end of the row. */
  readonly badge?: string;
  /** True when the row changed on the last manual refresh. */
  readonly changed?: boolean;
  /** True for a row drawn only to place the rows below it: its icon and label are muted. */
  readonly muted?: boolean;
}

export interface TreeProps<N extends TreeNode> extends RowsProps {
  /** Every node in order, each followed by its children. */
  readonly nodes: readonly N[];
  /** The keys of the open nodes; the caller owns them. */
  readonly open: ReadonlySet<RowKey>;
  /** Asks the caller to open or close a node. */
  readonly onOpenChange: (key: RowKey, open: boolean) => void;
  /** Every node stays as `open` has it: no key or click asks to close one, and `left` goes up. */
  readonly keepOpen?: boolean;
  readonly cursor: RowKey | undefined;
  readonly onCursorChange: (key: RowKey) => void;
  /** Maximum lines a row's label may wrap across; 1 by default. */
  readonly maxLines?: number;
  /** Expected outer width before first layout, so multi-line rows wrap on frame 1. */
  readonly widthHint?: number;
}

export interface TreeRow<N extends TreeNode> {
  readonly node: N;
  readonly hasChildren: boolean;
  readonly isOpen: boolean;
  /** The row of the node's parent, or -1 for a top node. */
  readonly parent: number;
}

/** The rows on show: every node whose ancestors are all open. */
export function treeRows<N extends TreeNode>(
  nodes: readonly N[],
  open: ReadonlySet<RowKey>,
): TreeRow<N>[] {
  const rows: TreeRow<N>[] = [];
  const ancestors: number[] = [];
  let hiddenBelow = Number.POSITIVE_INFINITY;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] as N;
    if (node.depth > hiddenBelow) continue;
    hiddenBelow = Number.POSITIVE_INFINITY;
    const hasChildren = (nodes[i + 1]?.depth ?? -1) > node.depth;
    const isOpen = hasChildren && open.has(node.key);
    if (hasChildren && !isOpen) hiddenBelow = node.depth;
    ancestors.length = Math.min(ancestors.length, node.depth);
    const parent = node.depth > 0 ? (ancestors[node.depth - 1] ?? -1) : -1;
    rows.push({ node, hasChildren, isOpen, parent });
    ancestors[node.depth] = rows.length - 1;
  }
  return rows;
}

function TreeLayer({
  target,
  props,
}: {
  target: { current: KitBoxRenderable | null };
  props: RowsProps;
}) {
  useCommandLayer(TREE_LAYER, {
    target,
    ...(props.active === undefined ? {} : { active: props.active }),
  });
  return null;
}

const INDENT = 2;
/** The cells of the open or closed mark before a label. */
const EXPANDER = 2;
/** Minimum cells for label text before wrapping to multiple lines. */
const MIN_WRAP_WIDTH = 4;

function nodePrefix(node: TreeNode): string {
  return node.icon === undefined ? "" : `${node.icon} `;
}

function fullLabelOf(node: TreeNode): string {
  return `${nodePrefix(node)}${node.label}`;
}

function wrapNode(node: TreeNode, width: number, maxLines: number): WrappedLines | undefined {
  if (maxLines <= 1 || width <= 0) return undefined;
  const left = node.depth * INDENT + EXPANDER;
  const prefixWidth = node.icon === undefined ? 0 : lineWidth(`${node.icon} `);
  const badgeWidth = node.badge === undefined ? 0 : lineWidth(` ${node.badge}`);
  const nextWidth = width - left - prefixWidth;
  const firstWidth = nextWidth - badgeWidth;
  if (firstWidth < MIN_WRAP_WIDTH || nextWidth < MIN_WRAP_WIDTH) return undefined;
  return wrapLines(node.label, firstWidth, nextWidth, maxLines);
}

export function Tree<N extends TreeNode>(props: TreeProps<N>) {
  const { nodes, open, onOpenChange, onCursorChange, maxLines = 1, widthHint } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const rows = useMemo(() => treeRows(nodes, open), [nodes, open]);
  const keyAt = (index: number) => (rows[index] as TreeRow<N>).node.key;
  const cursor = useCursorIndex(keyAt, rows.length, props.cursor);

  const toggle = (index: number, event: MouseEvent) => {
    const row = rows[index];
    if (row === undefined || !row.hasChildren || props.keepOpen === true) return;
    event.stopPropagation();
    props.onFocusRequest?.();
    onCursorChange(row.node.key);
    onOpenChange(row.node.key, !row.isOpen);
  };

  const rowHeight =
    maxLines > 1
      ? (index: number, width: number): number => {
          const row = rows[index];
          if (row === undefined) return 1;
          return wrapNode(row.node, width, maxLines)?.lines.length ?? 1;
        }
      : undefined;

  return (
    <RowsView
      {...props}
      target={target}
      emptyInset={MARK_WIDTH + EXPANDER}
      count={rows.length}
      cursor={cursor}
      {...(rowHeight === undefined ? {} : { rowHeight })}
      {...(widthHint === undefined ? {} : { widthHint })}
      onCursor={(index) => onCursorChange(keyAt(index))}
      onOpen={(index) => {
        const row = rows[index];
        if (row === undefined || !row.hasChildren) return false;
        if (!row.isOpen) onOpenChange(row.node.key, true);
        else if (rows[index + 1] !== undefined) onCursorChange(keyAt(index + 1));
        else return false;
        return true;
      }}
      onClose={(index) => {
        const row = rows[index];
        if (row === undefined) return false;
        if (row.isOpen && props.keepOpen !== true) onOpenChange(row.node.key, false);
        else if (row.parent >= 0) onCursorChange(keyAt(row.parent));
        else return false;
        return true;
      }}
      rowKey={keyAt}
      fullText={(index, width) => {
        const row = rows[index];
        if (row === undefined) return undefined;
        const left = row.node.depth * INDENT + EXPANDER;
        const full = fullLabelOf(row.node);
        const wrapped = wrapNode(row.node, width, maxLines);
        if (wrapped !== undefined) {
          return wrapped.truncated ? { text: full, left } : undefined;
        }
        const badge = row.node.badge === undefined ? 0 : lineWidth(` ${row.node.badge}`);
        return lineWidth(full) > width - left - badge ? { text: full, left } : undefined;
      }}
      isChanged={(index) => rows[index]?.node.changed === true}
      renderRow={(index, _selected, width) => {
        const row = rows[index] as TreeRow<N>;
        const mark = row.hasChildren ? (row.isOpen ? icons.expanded : icons.collapsed) : "";
        const prefix = nodePrefix(row.node);
        const badgeText = row.node.badge === undefined ? undefined : ` ${row.node.badge}`;
        const badgeWidth = badgeText === undefined ? 0 : lineWidth(badgeText);
        const wrapped = wrapNode(row.node, width, maxLines);
        const muted = row.node.muted === true;
        const labelColour = muted ? colours.mutedText : colours.text;
        const multiLine = wrapped !== undefined && wrapped.lines.length > 1;
        const icon = prefix !== "" && (
          <Line
            width={lineWidth(prefix)}
            fg={muted ? colours.mutedText : colours[row.node.iconColour ?? "text"]}
          >
            {prefix}
          </Line>
        );
        const continuation: ReactNode[] = [];
        if (multiLine) {
          const hang = prefix === "" ? 0 : lineWidth(prefix);
          for (let line = 1; line < wrapped.lines.length; line++) {
            continuation.push(
              <box
                key={`line-${line}`}
                flexDirection="row"
                height={1}
                flexShrink={0}
                paddingLeft={hang}
              >
                <Line grow fg={labelColour}>
                  {wrapped.lines[line]}
                </Line>
              </box>,
            );
          }
        }
        return (
          <>
            {row.node.depth > 0 && <box width={row.node.depth * INDENT} flexShrink={0} />}
            <box
              width={EXPANDER}
              height={1}
              flexShrink={0}
              onMouseDown={(event: MouseEvent) => toggle(index, event)}
            >
              <Line width={EXPANDER} fg={colours.mutedText}>
                {mark}
              </Line>
            </box>
            {multiLine ? (
              <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
                <box flexDirection="row" height={1} flexShrink={0}>
                  {icon}
                  <Line grow fg={labelColour}>
                    {wrapped.lines[0]}
                  </Line>
                  {badgeText !== undefined && (
                    <Line width={badgeWidth} shrink fg={colours.mutedText}>
                      {badgeText}
                    </Line>
                  )}
                </box>
                {continuation}
              </box>
            ) : (
              <>
                {icon}
                <Line grow fg={labelColour}>
                  {row.node.label}
                </Line>
                {badgeText !== undefined && (
                  <Line width={badgeWidth} shrink fg={colours.mutedText}>
                    {badgeText}
                  </Line>
                )}
              </>
            )}
          </>
        );
      }}
    >
      <TreeLayer target={target} props={props} />
    </RowsView>
  );
}
