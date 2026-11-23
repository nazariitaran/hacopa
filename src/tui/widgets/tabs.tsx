import type { MouseEvent } from "@opentui/core";
import { type ReactNode, useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { type Step, TABS, TABS_LAYER } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { Line } from "./text.tsx";

export interface Tab {
  readonly key: string;
  readonly label: string;
}

export interface TabsProps extends FocusProps {
  readonly tabs: readonly Tab[];
  /** The key of the tab on show. */
  readonly selected: string;
  readonly onSelect: (key: string) => void;
  /** The tab's body, mounted afresh on every switch. */
  readonly body: (key: string) => ReactNode;
}

/** A row of tabs over the body of the one on show; `left` and `right` switch, so does a click. */
export function Tabs(props: TabsProps) {
  const { tabs, selected, body, focused = false, active } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo(
    () => ({
      move(step: Step) {
        const { tabs: all, selected: current, onSelect } = latest.current;
        const next = all[all.findIndex((tab) => tab.key === current) + step];
        if (next === undefined) return false;
        onSelect(next.key);
        return true;
      },
    }),
    [latest],
  );
  useControl(TABS, target, control);
  useCommandLayer(TABS_LAYER, { target, ...given({ active }) });

  const pick = (key: string, event: MouseEvent) => {
    event.stopPropagation();
    latest.current.onFocusRequest?.();
    latest.current.onSelect(key);
  };

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <kit-box
        ref={target}
        focusable
        focused={focused}
        flexDirection="row"
        height={1}
        flexShrink={0}
        overflow="hidden"
        onMouseDown={() => latest.current.onFocusRequest?.()}
      >
        {tabs.map((tab, index) => {
          const on = tab.key === selected;
          const text = ` ${tab.label} `;
          // Each tab keeps its width while the row has room; the last is cut, the ones past it clipped.
          const last = index === tabs.length - 1;
          return (
            <box
              key={tab.key}
              flexShrink={last ? 1 : 0}
              width={lineWidth(text)}
              minWidth={0}
              {...given({
                backgroundColor: on ? (focused ? colours.selection : colours.surface) : undefined,
              })}
              onMouseDown={(event: MouseEvent) => pick(tab.key, event)}
            >
              <Line fg={on ? colours.text : colours.mutedText}>{text}</Line>
            </box>
          );
        })}
      </kit-box>
      <box key={selected} flexDirection="column" flexGrow={1} flexBasis={0}>
        {body(selected)}
      </box>
    </box>
  );
}
