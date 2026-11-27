import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatKeys } from "../commands/key-hint.ts";
import { useCommandContext, useCommandRegistry } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppState, AppStore } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { Form, type FormValue } from "../widgets/form.tsx";
import type { RowKey } from "../widgets/rows.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { type Tab, Tabs } from "../widgets/tabs.tsx";
import { Text } from "../widgets/text.tsx";
import { SETTINGS_PAGES } from "./commands.ts";
import {
  type BindingRow,
  bindingRows,
  projectFields,
  type SettingField,
  userFields,
} from "./fields.ts";
import { StatusList } from "./status-list.tsx";

type TabKey = "user" | "project";

const TABS: readonly Tab[] = [
  { key: "user", label: "User" },
  { key: "project", label: "Project" },
];

/** A part of the page that takes focus. */
type Part = "tabs" | "form" | "bindings" | "statuses";

/** The parts of a tab, in the order `tab` walks them. */
function partsOf(tab: TabKey, hasProject: boolean): readonly Part[] {
  if (tab === "user") return ["tabs", "form", "bindings"];
  return hasProject ? ["tabs", "form", "statuses"] : ["tabs"];
}

const FORM_WIDTH = 48;
/** The key table's data rows that stay in view however short the screen. */
const BINDINGS_LEAST_ROWS = 4;

const BINDING_COLUMNS: readonly Column<BindingRow>[] = [
  { id: "title", title: "Command", value: (row) => row.title },
  { id: "id", title: "Id", value: (row) => row.id },
  {
    id: "keys",
    title: "Keys",
    value: (row) => (row.keys.length === 0 ? "None" : row.keys.join(", ")),
    tone: (row) => (row.keys.length === 0 ? "mutedText" : undefined),
  },
];

function without<T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> {
  if (!Object.hasOwn(record, key)) return record;
  const { [key]: _, ...rest } = record;
  return rest;
}

function BindingsTable(props: {
  focused: boolean;
  onFocusRequest: () => void;
  active: ReactiveMatcher;
}) {
  const registry = useCommandRegistry();
  const { keymap } = useCommandContext();
  const rows = useMemo(
    () => bindingRows(registry, (keys) => formatKeys(keymap, keys)),
    [registry, keymap],
  );
  const [cursor, setCursor] = useState<RowKey | undefined>(rows[0]?.id);
  return (
    <Table
      title="Key bindings"
      rows={rows}
      rowKey={(row) => row.id}
      columns={BINDING_COLUMNS}
      cursor={cursor}
      onCursorChange={setCursor}
      {...props}
    />
  );
}

/**
 * The user and project settings in two tabs. Each field saves on its own through the app state: a
 * select when an option is chosen, a text field on `enter` or when focus leaves it changed. A refused
 * value stays in its field with the message under it.
 */
export function SettingsScreen() {
  const app = useAppStore();
  const state = useAppState();
  if (app === undefined || state === undefined) return null;
  return <Settings app={app} state={state} />;
}

function Settings({ app, state }: { app: AppStore; state: AppState }) {
  const colours = useColours();
  const { isTop, active } = useScreen();
  const page = useRef<BoxRenderable | null>(null);
  const [tab, setTab] = useState<TabKey>("user");
  const [part, setPart] = useState<Part>("tabs");
  // Where focus lands in the form when a key brings it there.
  const [entry, setEntry] = useState<Step | undefined>(undefined);
  // What was typed or chosen and is not saved yet, by field key. A key typed just before `tab` is in
  // the ref before the form reports that focus left the field.
  const draftsNow = useRef<Readonly<Record<string, string>>>({});
  const [drafts, setShownDrafts] = useState(draftsNow.current);
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  // A draft that stays after its field is left is one its save refused.
  useUnsavedWork(() => Object.keys(draftsNow.current).length > 0);

  const { project, user } = state;
  const parts = partsOf(tab, project !== null);
  const shownPart = parts.includes(part) ? part : "tabs";
  const fields: readonly SettingField[] =
    tab === "user"
      ? userFields(user, app.actions)
      : project === null
        ? []
        : projectFields(project, app.actions);
  const latest = useLatest({ fields, parts, part: shownPart });

  const control = useMemo(() => {
    const specOf = (key: string) => latest.current.fields.find((spec) => spec.field.key === key);
    const setDrafts = (next: Readonly<Record<string, string>>) => {
      draftsNow.current = next;
      setShownDrafts(next);
    };
    // A save that ends after the field changed again says nothing about what it holds now.
    const settle = (key: string, value: string) => {
      if (draftsNow.current[key] !== value) return;
      setDrafts(without(draftsNow.current, key));
      setMessages((was) => without(was, key));
    };
    const save = async (key: string, value: string) => {
      const spec = specOf(key);
      if (spec === undefined) return;
      if (value === spec.value) return settle(key, value);
      const refused = await spec.save(value);
      if (refused === undefined) settle(key, value);
      else if (draftsNow.current[key] === value) setMessages((was) => ({ ...was, [key]: refused }));
    };
    const saveTyped = (key: string) => {
      const draft = draftsNow.current[key];
      if (specOf(key)?.field.kind === "text" && draft !== undefined) void save(key, draft);
    };
    return {
      change(key: string, value: FormValue) {
        const text = String(value);
        setDrafts({ ...draftsNow.current, [key]: text });
        setMessages((was) => without(was, key));
        if (specOf(key)?.field.kind === "select") void save(key, text);
      },
      saveTyped,
      saveAllTyped() {
        for (const spec of latest.current.fields) saveTyped(spec.field.key);
      },
      move(step: Step) {
        const { parts: all, part: from } = latest.current;
        const at = Math.max(0, all.indexOf(from));
        setPart(all[(at + step + all.length) % all.length] ?? "tabs");
        setEntry(step);
      },
      back() {
        if (app.getState().screens.length > 1) app.actions.popScreen();
      },
    };
  }, [app, latest]);
  useControl(SETTINGS_PAGES, page, control);

  const values = Object.fromEntries(
    fields.map((spec) => [spec.field.key, drafts[spec.field.key] ?? spec.value]),
  );
  const formFocused = isTop && shownPart === "form";
  // Once the form holds focus, a later return (as from a screen pushed over this one) keeps its field.
  useLayoutEffect(() => {
    if (formFocused && entry !== undefined) setEntry(undefined);
  }, [formFocused, entry]);
  const form = (
    // Raised while it has focus, so an open select's list covers what comes after the form (row W3).
    // On the User tab the form gives up rows, and scrolls, before the key table goes below its least.
    <box
      maxWidth={FORM_WIDTH}
      flexShrink={tab === "user" ? 1 : 0}
      paddingTop={1}
      zIndex={formFocused ? 1 : 0}
    >
      <Form
        fields={fields.map((spec) => spec.field)}
        values={values}
        messages={messages}
        onChange={control.change}
        onSubmit={control.saveAllTyped}
        onCancel={control.back}
        onFieldLeave={control.saveTyped}
        onPassFocus={control.move}
        savesAtOnce
        focused={formFocused}
        onFocusRequest={() => {
          setPart("form");
          setEntry(undefined);
        }}
        active={active}
        {...(entry === undefined ? {} : { entry })}
      />
    </box>
  );

  const body = (key: string) => {
    if (key === "user") {
      return (
        <box flexDirection="column" flexGrow={1} flexBasis={0}>
          {form}
          <box flexShrink={0} paddingTop={1}>
            <Text fg={colours.mutedText}>
              To change a key, edit keyBindings in {state.settingsFile}
            </Text>
          </box>
          <box flexGrow={1} flexBasis={0} minHeight={BINDINGS_LEAST_ROWS + 3}>
            <BindingsTable
              focused={isTop && shownPart === "bindings"}
              onFocusRequest={() => setPart("bindings")}
              active={active}
            />
          </box>
        </box>
      );
    }
    if (project === null) {
      return (
        <box paddingTop={1}>
          <Text fg={colours.mutedText}>No project is open.</Text>
        </box>
      );
    }
    return (
      <box flexDirection="column" flexGrow={1} flexBasis={0}>
        {form}
        <StatusList
          app={app}
          statuses={project.statuses}
          focused={isTop && shownPart === "statuses"}
          onFocusRequest={() => setPart("statuses")}
          active={active}
        />
      </box>
    );
  };

  return (
    <box ref={page} flexDirection="column" flexGrow={1} flexBasis={0}>
      <Tabs
        tabs={TABS}
        selected={tab}
        onSelect={(key) => {
          const next = key === "project" ? "project" : "user";
          if (next === tab) return;
          // The switch unmounts the form before it sees focus leave.
          control.saveAllTyped();
          setTab(next);
        }}
        body={body}
        focused={isTop && shownPart === "tabs"}
        onFocusRequest={() => setPart("tabs")}
        active={active}
      />
    </box>
  );
}
