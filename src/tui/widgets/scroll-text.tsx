import type { ScrollBoxRenderable } from "@opentui/core";
import { type RefObject, useLayoutEffect, useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { ROWS_LAYER, type RowMove, type RowsControl, registerRows } from "./commands.ts";
import { type FocusProps, useLatest } from "./controls.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { Text } from "./text.tsx";

export interface ScrollTextProps extends FocusProps {
  /** Drawn as written, wrapped at words, its escape sequences stripped. */
  readonly text: string;
  /** The theme's text colour unless given. */
  readonly fg?: string;
  /** Drawn in the border, shortened to fit; with no title there is no border. */
  readonly title?: string;
}

/** False when the text was already scrolled as far as the move goes. */
function scroll(box: ScrollBoxRenderable, to: RowMove): boolean {
  const was = box.scrollTop;
  if (to === "first") box.scrollTo(0);
  else if (to === "last") box.scrollTo(box.scrollHeight);
  else if (to === "up" || to === "down") box.scrollBy(to === "up" ? -1 : 1);
  else box.scrollBy(to === "page-up" ? -1 : 1, "viewport");
  return box.scrollTop !== was;
}

/** The row keys (`field:rows`) scroll `body` while `target` has focus. */
export function useScrollKeys(
  target: RefObject<KitBoxRenderable | null>,
  body: RefObject<ScrollBoxRenderable | null>,
  active: FocusProps["active"],
): void {
  const control = useMemo<RowsControl>(
    () => ({
      move: (to) => body.current !== null && scroll(body.current, to),
      open: () => false,
      close: () => false,
    }),
    [body],
  );
  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : registerRows(box, control);
  }, [target, control]);
  useCommandLayer(ROWS_LAYER, { target, ...(active === undefined ? {} : { active }) });
}

/**
 * Wrapped text that scrolls: the row keys (`field:rows`) scroll it while it has focus, and the wheel
 * scrolls it under the pointer. OpenTUI's scrollbox holds the scroll position, so a covered screen
 * keeps it.
 */
export function ScrollText(props: ScrollTextProps) {
  const { text, fg, title, focused = false, active } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const body = useRef<ScrollBoxRenderable | null>(null);
  const latest = useLatest(props);
  useScrollKeys(target, body, active);

  const track = useMemo(
    () => ({
      showArrows: false,
      trackOptions: { backgroundColor: colours.surface, foregroundColor: colours.mutedText },
    }),
    [colours],
  );

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      // OpenTUI draws a border once any border colour is given, so they come with a title only.
      {...(title === undefined
        ? { border: false }
        : {
            border: true,
            fittedTitle: title,
            borderColor: focused ? colours.focus : colours.border,
            focusedBorderColor: colours.focus,
            titleColor: focused ? colours.focus : colours.accent,
          })}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      onMouseDown={() => latest.current.onFocusRequest?.()}
    >
      <scrollbox ref={body} flexGrow={1} flexBasis={0} verticalScrollbarOptions={track}>
        <Text {...(fg === undefined ? {} : { fg })}>{text}</Text>
      </scrollbox>
    </kit-box>
  );
}
