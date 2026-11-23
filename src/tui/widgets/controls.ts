import type { CliRenderer, Renderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type RefObject, useLayoutEffect, useRef } from "react";

/** What every widget that takes focus is given; the caller owns which one has it. */
export interface FocusProps {
  /** The widget's keys work only while it has focus. */
  readonly focused?: boolean;
  /** A click on the widget asks the caller for focus. */
  readonly onFocusRequest?: () => void;
  /** False while the widget's screen is not on top. */
  readonly active?: ReactiveMatcher;
}

/** A ref that holds the latest value, for a handler made once to read. */
export function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  return latest;
}

/** One kind of widget's actions, each tied to the box that holds the widget. */
export interface Controls<C> {
  /** Returns the function that unties it. */
  register(target: Renderable, control: C): () => void;
  /** The control of the focused renderable, or of the nearest box around it that has one. */
  nearest(renderer: CliRenderer): C | undefined;
}

export function createControls<C>(): Controls<C> {
  const controls = new WeakMap<Renderable, C>();
  return {
    register(target, control) {
      controls.set(target, control);
      return () => {
        if (controls.get(target) === control) controls.delete(target);
      };
    },
    nearest(renderer) {
      for (let at = renderer.currentFocusedRenderable; at !== null; at = at.parent) {
        const control = controls.get(at);
        if (control !== undefined) return control;
      }
      return undefined;
    },
  };
}

/** Ties the control to the target for as long as both stay the same. */
export function useControl<C>(
  controls: Controls<C>,
  target: RefObject<Renderable | null>,
  control: C,
): void {
  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : controls.register(box, control);
  }, [controls, target, control]);
}
