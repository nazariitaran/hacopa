import type { MouseEvent } from "@opentui/core";
import { useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { TREE_LAYER } from "./commands.ts";
import { lineWidth } from "./cut.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { MARK_WIDTH, type RowKey, type RowsProps, RowsView, useCursorIndex } from "./rows.tsx";
import { Line } from "./text.tsx";

export interface TreeNode {
  readonly key: RowKey;
  /** 0 for a top node; a node's children follow it, one deeper. */
  readonly depth: number;
  readonly label: string;
  /** Optional muted badge drawn at the right end of the row. */
  readonly badge?: string;
  /** True when the row changed on the last manual refresh. */
  readonly changed?: boolean;
}

export interface TreeProps<N extends TreeNode> extends RowsProps {
  /** Every node in order, each followed by its children. */
  readonly nodes: readonly N[];
  /** The keys of the open nodes; the caller owns them. */
  readonly open: ReadonlySet<RowKey>;
  /** Asks the caller to open or close a node. */
  readonly onOpenChange: (key: RowKey, open: boolean) => void;
  readonly cursor: RowKey | undefined;
  readonly onCursorChange: (key: RowKey) => void;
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

export function Tree<N extends TreeNode>(props: TreeProps<N>) {
  const { nodes, open, onOpenChange, onCursorChange } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const rows = useMemo(() => treeRows(nodes, open), [nodes, open]);
  const keyAt = (index: number) => (rows[index] as TreeRow<N>).node.key;
  const cursor = useCursorIndex(keyAt, rows.length, props.cursor);

  const toggle = (index: number, event: MouseEvent) => {
    const row = rows[index];
    if (row === undefined || !row.hasChildren) return;
    event.stopPropagation();
    props.onFocusRequest?.();
    onCursorChange(row.node.key);
    onOpenChange(row.node.key, !row.isOpen);
  };

  return (
    <RowsView
      {...props}
      target={target}
      emptyInset={MARK_WIDTH + EXPANDER}
      count={rows.length}
      cursor={cursor}
      onCursor={(index) => onCursorChange(keyAt(index))}
      onOpen={(index) => {
        const row = rows[index];
        if (row === undefined || !row.hasChildren) return;
        if (!row.isOpen) onOpenChange(row.node.key, true);
        else if (rows[index + 1] !== undefined) onCursorChange(keyAt(index + 1));
      }}
      onClose={(index) => {
        const row = rows[index];
        if (row === undefined) return;
        if (row.isOpen) onOpenChange(row.node.key, false);
        else if (row.parent >= 0) onCursorChange(keyAt(row.parent));
      }}
      rowKey={keyAt}
      fullText={(index, width) => {
        const row = rows[index];
        if (row === undefined) return undefined;
        const left = row.node.depth * INDENT + EXPANDER;
        const badge = row.node.badge === undefined ? 0 : lineWidth(` ${row.node.badge}`);
        return lineWidth(row.node.label) > width - left - badge
          ? { text: row.node.label, left }
          : undefined;
      }}
      isChanged={(index) => rows[index]?.node.changed === true}
      renderRow={(index) => {
        const row = rows[index] as TreeRow<N>;
        const mark = row.hasChildren ? (row.isOpen ? icons.expanded : icons.collapsed) : "";
        return (
          <>
            {row.node.depth > 0 && <box width={row.node.depth * INDENT} flexShrink={0} />}
            <box
              width={EXPANDER}
              flexShrink={0}
              onMouseDown={(event: MouseEvent) => toggle(index, event)}
            >
              <Line width={EXPANDER} fg={colours.mutedText}>
                {mark}
              </Line>
            </box>
            <Line grow>{row.node.label}</Line>
            {row.node.badge !== undefined && (
              <Line width={lineWidth(` ${row.node.badge}`)} shrink fg={colours.mutedText}>
                {` ${row.node.badge}`}
              </Line>
            )}
          </>
        );
      }}
    >
      <TreeLayer target={target} props={props} />
    </RowsView>
  );
}
