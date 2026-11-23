import { useCallback, useSyncExternalStore } from "react";
import type { AppStore } from "../state/app-state.ts";
import {
  ChoiceDialog,
  type ChoiceDialogProps,
  ConfirmDialog,
  type ConfirmDialogProps,
  Dialog,
  type DialogProps,
} from "../widgets/dialog.tsx";
import { useAppStore } from "./app-slot.tsx";
import { useScreen } from "./screen-place.tsx";

export type ConfirmSpec = Pick<
  ConfirmDialogProps,
  "title" | "body" | "confirmLabel" | "cancelLabel"
>;
export type ChoiceSpec = Pick<
  ChoiceDialogProps,
  "title" | "body" | "options" | "initial" | "confirmLabel" | "cancelLabel"
>;
export type AskSpec = Pick<DialogProps, "title" | "body" | "buttons" | "initialButton">;

type Open =
  | { readonly kind: "confirm"; readonly spec: ConfirmSpec; resolve(answer: boolean): void }
  | {
      readonly kind: "choice";
      readonly spec: ChoiceSpec;
      resolve(answer: string | undefined): void;
    }
  | { readonly kind: "ask"; readonly spec: AskSpec; resolve(answer: string | undefined): void };

/**
 * The dialogs on the stack, by screen id. The app state holds only data, so what a dialog shows and
 * the promise it answers live here, beside it.
 */
interface DialogHost {
  get(id: number): Open | undefined;
  subscribe(listener: () => void): () => void;
  open(entry: (id: number) => Open): void;
  /**
   * Takes the dialog off the stack and returns it, so its answer is given once. Only the dialog on
   * top answers: one under another takes no keys, and a click on it is no answer.
   */
  close(id: number): Open | undefined;
}

function cancel(entry: Open): void {
  if (entry.kind === "confirm") entry.resolve(false);
  else entry.resolve(undefined);
}

function createHost(app: AppStore): DialogHost {
  const open = new Map<number, Open>();
  const listeners = new Set<() => void>();
  let unwatch: (() => void) | undefined;
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };

  // A dialog that leaves the stack any other way, as when showPage() drops it, answers as cancelled.
  const stopWhenNoneOpen = () => {
    if (open.size > 0) return;
    unwatch?.();
    unwatch = undefined;
  };
  const watch = () => {
    unwatch ??= app.subscribe(() => {
      const ids = new Set(app.getState().screens.map((screen) => screen.id));
      const gone = [...open].filter(([id]) => !ids.has(id));
      for (const [id] of gone) open.delete(id);
      stopWhenNoneOpen();
      if (gone.length > 0) notify();
      for (const [, entry] of gone) cancel(entry);
    });
  };

  return {
    get: (id) => open.get(id),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    open(entry) {
      const { id } = app.actions.pushScreen("dialog");
      open.set(id, entry(id));
      watch();
      notify();
    },
    close(id) {
      const entry = open.get(id);
      if (entry === undefined || app.getState().screens.at(-1)?.id !== id) return undefined;
      open.delete(id);
      stopWhenNoneOpen();
      notify();
      app.actions.popScreen();
      return entry;
    },
  };
}

const hosts = new WeakMap<AppStore, DialogHost>();

function hostOf(app: AppStore): DialogHost {
  let host = hosts.get(app);
  if (host === undefined) {
    host = createHost(app);
    hosts.set(app, host);
  }
  return host;
}

/** Opens a question with a confirm and a cancel button; true when it is confirmed. */
export function confirm(app: AppStore, spec: ConfirmSpec): Promise<boolean> {
  return new Promise((resolve) => hostOf(app).open(() => ({ kind: "confirm", spec, resolve })));
}

/** Opens a choice among options; the chosen value, or undefined when it is cancelled. */
export function choose(app: AppStore, spec: ChoiceSpec): Promise<string | undefined> {
  return new Promise((resolve) => hostOf(app).open(() => ({ kind: "choice", spec, resolve })));
}

/** Opens a dialog with any buttons; the pressed button's key, or undefined when it is cancelled. */
export function ask(app: AppStore, spec: AskSpec): Promise<string | undefined> {
  return new Promise((resolve) => hostOf(app).open(() => ({ kind: "ask", spec, resolve })));
}

function noChange(): () => void {
  return () => {};
}

/** The `dialog` screen: draws the dialog its id holds, and answers it when it closes. */
export function DialogScreen() {
  const app = useAppStore();
  const { screen, isTop, active } = useScreen();
  const host = app === undefined ? undefined : hostOf(app);
  const subscribe = useCallback(
    (listener: () => void) => host?.subscribe(listener) ?? noChange(),
    [host],
  );
  const entry = useSyncExternalStore(subscribe, () => host?.get(screen.id));
  if (host === undefined || entry === undefined) return null;
  const place = { focused: isTop, active };
  switch (entry.kind) {
    case "confirm":
      return (
        <ConfirmDialog
          {...entry.spec}
          {...place}
          onAnswer={(yes) => {
            if (host.close(screen.id) !== undefined) entry.resolve(yes);
          }}
        />
      );
    case "choice":
      return (
        <ChoiceDialog
          {...entry.spec}
          {...place}
          onAnswer={(value) => {
            if (host.close(screen.id) !== undefined) entry.resolve(value);
          }}
        />
      );
    case "ask":
      return (
        <Dialog
          {...entry.spec}
          {...place}
          onButton={(key) => {
            if (host.close(screen.id) !== undefined) entry.resolve(key);
          }}
          onCancel={() => {
            if (host.close(screen.id) !== undefined) entry.resolve(undefined);
          }}
        />
      );
  }
}
