import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { AppStore } from "../state/app-state.ts";
import {
  ChoiceDialog,
  type ChoiceDialogProps,
  ConfirmDialog,
  type ConfirmDialogProps,
  Dialog,
  type DialogProps,
  FormDialog,
  type FormDialogProps,
} from "../widgets/dialog.tsx";
import { type FormValues, formChanged } from "../widgets/form.tsx";
import { useAppStore } from "./app-slot.tsx";
import { useScreen } from "./screen-place.tsx";
import { useUnsavedWork } from "./unsaved-work.ts";

export type ConfirmSpec = Pick<
  ConfirmDialogProps,
  "title" | "body" | "confirmLabel" | "cancelLabel"
>;
export type ChoiceSpec = Pick<
  ChoiceDialogProps,
  "title" | "body" | "options" | "initial" | "confirmLabel" | "cancelLabel"
>;
export type AskSpec = Pick<DialogProps, "title" | "body" | "buttons" | "initialButton">;
export type FormSpec = Pick<
  FormDialogProps,
  "title" | "body" | "fields" | "values" | "submitLabel" | "cancelLabel"
> & {
  /**
   * Runs on each submit while the dialog stays open: a message by field key refuses the values and
   * shows under the fields, undefined accepts them and closes the dialog. `form` reloads the dialog
   * on other values.
   */
  readonly submit: (
    values: FormValues,
    form: AskedForm,
  ) => Promise<Readonly<Record<string, string>> | undefined>;
};

/** The form dialog, as its submit sees it. */
export interface AskedForm {
  /**
   * Opens the form again on `values`, as if they were the ones it opened with: what was typed and
   * the messages go. Messages the submit then returns show over them.
   */
  reload(values: FormValues): void;
}

/** What a dialog that draws itself gets from its screen. */
export interface DialogPlace<T> {
  readonly focused: boolean;
  readonly active: ReactiveMatcher;
  /** Takes the dialog off the stack with its answer; undefined is a cancel. */
  answer(value: T | undefined): void;
}

type Open =
  | { readonly kind: "confirm"; readonly spec: ConfirmSpec; resolve(answer: boolean): void }
  | {
      readonly kind: "choice";
      readonly spec: ChoiceSpec;
      resolve(answer: string | undefined): void;
    }
  | { readonly kind: "ask"; readonly spec: AskSpec; resolve(answer: string | undefined): void }
  | {
      readonly kind: "form";
      readonly spec: FormSpec;
      resolve(answer: FormValues | undefined): void;
    }
  | {
      readonly kind: "drawn";
      readonly draw: (place: DialogPlace<unknown>) => ReactNode;
      resolve(answer: unknown): void;
    };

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

/**
 * Opens a form in a dialog, which stays open until `submit` accepts the values; the accepted
 * values, or undefined when it is cancelled.
 */
export function askForm(app: AppStore, spec: FormSpec): Promise<FormValues | undefined> {
  return new Promise((resolve) => hostOf(app).open(() => ({ kind: "form", spec, resolve })));
}

/**
 * Opens a dialog that draws itself, placing its own box over the screen below; the answer it gives,
 * or undefined when it is cancelled.
 */
export function askWith<T>(
  app: AppStore,
  draw: (place: DialogPlace<T>) => ReactNode,
): Promise<T | undefined> {
  return new Promise((resolve) =>
    hostOf(app).open(() => ({
      kind: "drawn",
      draw: draw as (place: DialogPlace<unknown>) => ReactNode,
      resolve: resolve as (answer: unknown) => void,
    })),
  );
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
  if (app === undefined || host === undefined || entry === undefined) return null;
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
    case "form":
      return (
        <FormScreen
          entry={entry}
          onError={app.actions.showError}
          {...place}
          answer={(values) => {
            if (host.close(screen.id) !== undefined) entry.resolve(values);
          }}
        />
      );
    case "drawn":
      return entry.draw({
        ...place,
        answer: (value) => {
          if (host.close(screen.id) !== undefined) entry.resolve(value);
        },
      });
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

/**
 * A form dialog that hands each submit to its spec, one at a time, and shows what it refuses. While a
 * submit runs, a cancel does nothing, since the write may still land; a submit that fails is shown
 * as the notice and leaves the dialog open.
 */
function FormScreen(props: {
  entry: Extract<Open, { kind: "form" }>;
  answer: (values: FormValues | undefined) => void;
  onError: (error: unknown) => void;
  focused: boolean;
  active: ReactiveMatcher;
}) {
  const { spec } = props.entry;
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  const [opened, setOpened] = useState(spec.values);
  // A reload opens the form again on other values, so it is drawn afresh.
  const [generation, setGeneration] = useState(0);
  const busy = useRef(false);
  const typed = useRef(spec.values);
  const openedNow = useRef(spec.values);
  useUnsavedWork(() => formChanged(spec.fields, openedNow.current, typed.current));
  const form: AskedForm = {
    reload(values) {
      openedNow.current = values;
      typed.current = values;
      setOpened(values);
      setMessages({});
      setGeneration((was) => was + 1);
    },
  };
  const submit = async (values: FormValues) => {
    if (busy.current) return;
    busy.current = true;
    // An earlier refusal would show again behind whatever this submit asks.
    setMessages({});
    try {
      const refused = await spec.submit(values, form);
      if (refused === undefined) props.answer(values);
      else setMessages(refused);
    } catch (error) {
      props.onError(error);
    } finally {
      busy.current = false;
    }
  };
  return (
    <FormDialog
      key={generation}
      {...spec}
      values={opened}
      messages={messages}
      onChange={(values) => {
        typed.current = values;
      }}
      onSubmit={(values) => void submit(values)}
      onCancel={() => {
        if (!busy.current) props.answer(undefined);
      }}
      focused={props.focused}
      active={props.active}
    />
  );
}
