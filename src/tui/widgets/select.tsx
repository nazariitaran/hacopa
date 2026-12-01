import type { Renderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { SELECT_LAYER, SELECT_LIST_LAYER, SELECT_LISTS, SELECTS, type Step } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { RowsView } from "./rows.tsx";
import { Line } from "./text.tsx";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectProps extends FocusProps {
  readonly options: readonly SelectOption[];
  /** The value chosen; one no option has shows as nothing chosen. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Shown while no option is chosen. */
  readonly placeholder?: string;
}

/** The most rows the open list shows; it scrolls past them. */
export const SELECT_ROWS = 6;

/** The rows on screen above and below a line, inside every box that clips it. */
interface Room {
  readonly above: number;
  readonly below: number;
}

/** Measured on the last frame's layout. */
function roomAround(line: Renderable): Room {
  let top = Number.NEGATIVE_INFINITY;
  let bottom = Number.POSITIVE_INFINITY;
  for (let box = line.parent; box !== null; box = box.parent) {
    if (box.parent !== null && box.overflow === "visible") continue;
    top = Math.max(top, box.y);
    bottom = Math.min(bottom, box.y + box.height);
  }
  return { above: Math.max(0, line.y - top), below: Math.max(0, bottom - line.y - 1) };
}

/**
 * Where the open list goes, relative to the select's line: below it when its rows fit there or
 * there is no more room above, else above it; shortened to the room it has, and scrolled.
 */
function placeList(count: number, room: Room): { top: number; height: number } {
  const wanted = Math.min(count, SELECT_ROWS);
  if (room.below >= wanted || room.below >= room.above) {
    return { top: 1, height: Math.max(1, Math.min(wanted, room.below)) };
  }
  const height = Math.min(wanted, room.above);
  return { top: -height, height };
}

function sameRoom(a: Room, b: Room): boolean {
  return a.above === b.above && a.below === b.below;
}

function OpenList(props: {
  options: readonly SelectOption[];
  start: number;
  line: RefObject<Renderable | null>;
  room: Room;
  onRoom: (room: Room) => void;
  focused: boolean;
  active: ReactiveMatcher | undefined;
  onChoose: (value: string) => void;
  onClose: () => void;
}) {
  const { options, focused, active } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const [kept, setCursor] = useState(props.start);
  // The options can shrink while the list is open.
  const cursor = Math.min(kept, options.length - 1);
  const latest = useLatest({ ...props, cursor });
  const control = useMemo(
    () => ({
      choose() {
        const { options: all, cursor: at, onChoose } = latest.current;
        const option = all[at];
        if (option !== undefined) onChoose(option.value);
      },
      close: () => latest.current.onClose(),
    }),
    [latest],
  );
  useControl(SELECT_LISTS, target, control);
  useCommandLayer(SELECT_LIST_LAYER, { target, ...given({ active }) });
  // OpenTUI has no event for a box that moves, so each frame drawn checks the room again: a resize
  // or a scroll while the list is open changes it.
  const remeasure = useCallback(() => {
    const { line, room, onRoom } = latest.current;
    if (line.current === null) return;
    const now = roomAround(line.current);
    if (!sameRoom(now, room)) onRoom(now);
  }, [latest]);
  const place = placeList(options.length, props.room);
  return (
    // A zIndex orders a box among its siblings only: one that holds the select raises itself too.
    <box
      position="absolute"
      top={place.top}
      left={0}
      width="100%"
      height={place.height}
      zIndex={1}
      backgroundColor={colours.surface}
      renderBefore={remeasure}
    >
      <RowsView
        target={target}
        focused={focused}
        {...given({ active })}
        count={options.length}
        cursor={cursor}
        onCursor={setCursor}
        // An arrow past either end must not move the form's focus out from under the open list.
        keepsEdges
        onRowClick={(index) => {
          const option = options[index];
          if (option !== undefined) latest.current.onChoose(option.value);
        }}
        rowKey={(index) => options[index]?.value ?? index}
        renderRow={(index) => <Line grow>{options[index]?.label ?? ""}</Line>}
      />
    </box>
  );
}

/**
 * The chosen option on one line. `enter`, `space` or a click opens the list over what is below it;
 * `enter` or a click chooses, `escape` closes it unchanged, and so does losing focus. `left` and
 * `right` choose the option before or after the chosen one without opening the list; with nothing
 * chosen, `right` chooses the first.
 */
export function Select(props: SelectProps) {
  const { options, value, placeholder = "", focused = false, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  // The room the open list has; null while it is closed.
  const [open, setOpen] = useState<Room | null>(null);
  const isOpen = open !== null && focused && options.length > 0;
  // A list that is not shown is closed, so it does not open again by itself when it could.
  useLayoutEffect(() => {
    if (open !== null && !isOpen) setOpen(null);
  }, [open, isOpen]);

  const latest = useLatest(props);
  const control = useMemo(
    () => ({
      open() {
        if (latest.current.options.length === 0 || target.current === null) return false;
        setOpen(roomAround(target.current));
        return true;
      },
      step(step: Step) {
        const { options: all, value: chosen, onChange } = latest.current;
        const next = all[all.findIndex((option) => option.value === chosen) + step];
        if (next === undefined) return false;
        onChange(next.value);
        return true;
      },
    }),
    [latest],
  );
  useControl(SELECTS, target, control);
  useCommandLayer(SELECT_LAYER, { target, ...given({ active }) });

  const index = options.findIndex((option) => option.value === value);
  const chosen = options[index];
  return (
    <box position="relative" height={1} flexShrink={0} zIndex={isOpen ? 1 : 0}>
      <kit-box
        ref={target}
        focusable
        focused={focused && !isOpen}
        flexDirection="row"
        height={1}
        backgroundColor={focused ? colours.selection : colours.surface}
        onMouseDown={() => {
          latest.current.onFocusRequest?.();
          const line = target.current;
          setOpen((was) =>
            was === null && line !== null && latest.current.options.length > 0
              ? roomAround(line)
              : null,
          );
        }}
      >
        <Line grow fg={chosen === undefined ? colours.mutedText : colours.text}>
          {chosen?.label ?? placeholder}
        </Line>
        {/* A cell after the mark: a Nerd Font glyph can draw wider than its cell. */}
        <Line width={3} align="right" fg={focused ? colours.text : colours.accent}>
          {`${icons.expanded} `}
        </Line>
      </kit-box>
      {isOpen ? (
        <OpenList
          options={options}
          start={Math.max(0, index)}
          line={target}
          room={open}
          onRoom={(room) => setOpen((was) => (was === null ? null : room))}
          focused={focused}
          active={active}
          onChoose={(next) => {
            setOpen(null);
            if (next !== latest.current.value) latest.current.onChange(next);
          }}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </box>
  );
}
