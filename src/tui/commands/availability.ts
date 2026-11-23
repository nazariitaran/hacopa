import { useLayoutEffect, useRef } from "react";

/**
 * Tells the footer that what a command's `available` check reads has changed outside the app state
 * and the keymap: a view's cursor in its own React state, the ticket a view reports.
 */
const listeners = new Set<() => void>();
let version = 0;

export function subscribeAvailability(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Changes on every notice. */
export function availabilityVersion(): number {
  return version;
}

export function notifyAvailability(): void {
  version += 1;
  for (const listener of [...listeners]) listener();
}

const NOTHING = Symbol("nothing");

/**
 * Notifies, once the render is committed, when `value` differs from the one the last render gave,
 * and when the component mounts and unmounts: `value` stands for what its checks read.
 */
export function useAvailabilityReport(value: unknown): void {
  const last = useRef<unknown>(NOTHING);
  useLayoutEffect(() => {
    if (Object.is(last.current, value)) return;
    last.current = value;
    notifyAvailability();
  });
  useLayoutEffect(() => notifyAvailability, []);
}
