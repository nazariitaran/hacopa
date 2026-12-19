import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { shortPath } from "../../service/user-settings.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { formatKeys } from "../commands/key-hint.ts";
import { useCommandContext, useCommandLayer, useCommandRegistry } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppState, AppStore } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { Form, type FormValue } from "../widgets/form.tsx";
import type { RowKey } from "../widgets/rows.tsx";
import { SaveMark } from "../widgets/save-mark.tsx";
import { type SectionGroup, SectionList } from "../widgets/section-list.tsx";
import { SectionTitle } from "../widgets/section-title.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { Line, Text } from "../widgets/text.tsx";
import { TextField } from "../widgets/text-field.tsx";
import {
  SETTINGS_FILTER_LAYER,
  SETTINGS_KEYS_LAYER,
  SETTINGS_PAGES,
  type SettingsControl,
} from "./commands.ts";
import {
  agentFields,
  type BindingRow,
  bindingRows,
  filterBindings,
  globalSections,
  isProjectSection,
  PROJECT_SECTIONS,
  projectFields,
  type Section,
  type SectionKey,
  type SettingField,
  userFields,
} from "./fields.ts";
import { StatusList } from "./status-list.tsx";

/** A part of the page that takes focus. */
type Part = "nav" | "form" | "filter" | "keys" | "statuses";

/** The parts of a section, in the order `tab` walks them, the sidebar first. */
function partsOf(section: Section): readonly Part[] {
  if (section.key === "keys") return ["nav", "form", "filter", "keys"];
  if (section.fields !== undefined) return ["nav", "form"];
  // The coding agents' section has no form while no agent is found.
  return section.key === "statuses" ? ["nav", "statuses"] : ["nav"];
}

/** The part above or below `from` in the section, which the sidebar beside it is not. */
function stackedPart(parts: readonly Part[], from: Part, step: Step): Part | undefined {
  if (from === "nav") return undefined;
  const stacked = parts.filter((part) => part !== "nav");
  return stacked[stacked.indexOf(from) + step];
}

/** Where focus lands when it comes into the section from the sidebar. */
function mainPart(section: Section): Part {
  if (section.key === "keys") return "keys";
  if (section.fields !== undefined) return "form";
  return section.key === "statuses" ? "statuses" : "nav";
}

/** The page's own actions, beside those its commands run. */
interface PageControl extends SettingsControl {
  change(key: string, value: FormValue): void;
  saveTyped(key: string): void;
  saveAllTyped(): void;
  /** Drops what was typed in the section's text fields and not saved, refused or not. */
  dropTyped(): void;
  choose(key: SectionKey): void;
  focus(part: Part, step?: Step): void;
}

const NAV_WIDTH = 22;
const LABEL_WIDTH = 22;
const FIELD_WIDTH = 30;
const FILTER_LABEL = "Filter";

const BINDING_COLUMNS: readonly Column<BindingRow & { readonly first: boolean }>[] = [
  {
    id: "area",
    title: "Area",
    width: 10,
    shrinkTo: 6,
    value: (row) => (row.first ? row.area : ""),
    tone: () => "mutedText",
  },
  { id: "title", title: "Command", minWidth: 12, value: (row) => row.title },
  {
    id: "keys",
    title: "Keys",
    width: 20,
    shrinkTo: 10,
    value: (row) => (row.keys.length === 0 ? "None" : row.keys.join(", ")),
    tone: (row) => (row.keys.length === 0 ? "mutedText" : "accent"),
  },
];

function without<T>(record: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> {
  if (!Object.hasOwn(record, key)) return record;
  const { [key]: _, ...rest } = record;
  return rest;
}

/**
 * The settings in sections: a sidebar of this project's and the global ones, and the section under
 * its cursor beside it. Each field saves on its own through the app state: a select when an option
 * is chosen, a text field on `enter` or when focus leaves it changed. A refused value stays in its
 * field with the message under it.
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
  const { project, user } = state;
  const agentSpecs = agentFields(state.agentTargets, app.actions, shortPath);

  const groups: readonly { title: string; sections: readonly Section[] }[] = [
    ...(project === null ? [] : [{ title: "Project", sections: PROJECT_SECTIONS }]),
    { title: "Global", sections: globalSections(agentSpecs) },
  ];
  const all = groups.flatMap((group) => group.sections);
  const [chosen, setChosen] = useState<SectionKey>(project === null ? "appearance" : "general");
  const section = all.find((each) => each.key === chosen) ?? (all[0] as Section);
  const [part, setPart] = useState<Part>("nav");
  const parts = partsOf(section);
  const shownPart = parts.includes(part) ? part : "nav";
  // Where focus lands in the form when a key brings it there.
  const [entry, setEntry] = useState<Step | undefined>(undefined);

  // What was typed or chosen and is not saved yet, by field key. A key typed just before `tab` is in
  // the ref before the form reports that focus left the field.
  const draftsNow = useRef<Readonly<Record<string, string>>>({});
  const [drafts, setShownDrafts] = useState(draftsNow.current);
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  // The value of each save not yet answered, by field key.
  const saving = useRef(new Map<string, string>());
  // The field whose save the page marks beside it: the last one saved, while it runs and after.
  const [mark, setMark] = useState<{
    readonly key: string;
    /** Which save it marks: only that save's answer changes it. */
    readonly id: number;
    readonly saving: boolean;
  } | null>(null);
  const lastSave = useRef(0);
  // A draft that stays after its field is left is one its save refused.
  useUnsavedWork(() => Object.keys(draftsNow.current).length > 0);

  const specs: readonly SettingField[] = [
    ...userFields(user, project, app.actions, state.update),
    ...(project === null ? [] : projectFields(project, user, app.actions)),
    ...agentSpecs,
  ];
  const fields = (section.fields ?? []).flatMap((key) => {
    const spec = specs.find((each) => each.field.key === key);
    return spec === undefined ? [] : [spec];
  });

  const registry = useCommandRegistry();
  const { keymap } = useCommandContext();
  const bindings = useMemo(
    () => bindingRows(registry, (keys) => formatKeys(keymap, keys)),
    [registry, keymap],
  );
  const [filter, setFilter] = useState("");
  const shownBindings = useMemo(() => {
    const rows = filterBindings(bindings, filter);
    return rows.map((row, index) => ({ ...row, first: rows[index - 1]?.area !== row.area }));
  }, [bindings, filter]);
  const [keyCursor, setKeyCursor] = useState<RowKey | undefined>(bindings[0]?.id);

  const latest = useLatest({
    bindings,
    fields,
    parts,
    part: shownPart,
    section,
    all,
    shownBindings,
    keyCursor,
    filter,
  });

  const control = useMemo((): PageControl => {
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
      // A click on the sidebar leaves the field by more than one way at once.
      if (saving.current.get(key) === value) return;
      saving.current.set(key, value);
      const id = ++lastSave.current;
      setMark({ key, id, saving: true });
      try {
        const refused = await spec.save(value);
        if (refused === undefined) {
          settle(key, value);
          setMark((was) => (was?.id === id ? { key, id, saving: false } : was));
        } else {
          setMark((was) => (was?.id === id ? null : was));
          if (draftsNow.current[key] === value) {
            setMessages((was) => ({ ...was, [key]: refused }));
            // A refused tick goes back to what is saved: nothing is left to save.
            if (spec.field.kind === "checkbox") setDrafts(without(draftsNow.current, key));
          }
        }
      } catch (error) {
        setMark((was) => (was?.id === id ? null : was));
        app.actions.showError(error);
      } finally {
        if (saving.current.get(key) === value) saving.current.delete(key);
      }
    };
    const saveTyped = (key: string) => {
      const draft = draftsNow.current[key];
      if (specOf(key)?.field.kind === "text" && draft !== undefined) void save(key, draft);
    };
    const saveAllTyped = () => {
      for (const spec of latest.current.fields) saveTyped(spec.field.key);
    };
    const focus = (next: Part, step?: Step) => {
      if (next === "nav") saveAllTyped();
      setPart(next);
      setEntry(step);
    };
    return {
      change(key: string, value: FormValue) {
        const text = String(value);
        setDrafts({ ...draftsNow.current, [key]: text });
        setMessages((was) => without(was, key));
        // Typing again makes the value unsaved; a select or a checkbox saves at once and marks itself.
        setMark((was) => (was?.key === key ? null : was));
        const kind = specOf(key)?.field.kind;
        if (kind === "select" || kind === "checkbox") void save(key, text);
      },
      saveTyped,
      saveAllTyped,
      dropTyped() {
        for (const spec of latest.current.fields) {
          const key = spec.field.key;
          if (spec.field.kind !== "text") continue;
          setDrafts(without(draftsNow.current, key));
          setMessages((was) => without(was, key));
        }
      },
      choose(key: SectionKey) {
        saveAllTyped();
        if (key !== latest.current.section.key) {
          setMark((was) => (was?.saving === true ? was : null));
        }
        setChosen(key);
      },
      focus,
      move(step: Step) {
        const { parts: walk, part: from } = latest.current;
        const at = Math.max(0, walk.indexOf(from));
        focus(walk[(at + step + walk.length) % walk.length] ?? "nav", step);
        return true;
      },
      enter() {
        if (latest.current.part !== "nav") return false;
        focus(mainPart(latest.current.section), 1);
        return true;
      },
      leave() {
        if (latest.current.part === "nav") return false;
        focus("nav");
        return true;
      },
      inSection: () => latest.current.part !== "nav",
      stepPart(step: Step) {
        const to = stackedPart(latest.current.parts, latest.current.part, step);
        if (to === undefined) return false;
        focus(to, step);
        return true;
      },
      canStepPart: (step: Step) =>
        stackedPart(latest.current.parts, latest.current.part, step) !== undefined,
      focusFilter() {
        if (latest.current.part === "filter") return false;
        focus("filter");
        return true;
      },
      leaveFilter() {
        if (latest.current.part !== "filter") return false;
        focus("keys");
        return true;
      },
      clearFilter() {
        if (latest.current.filter === "") return false;
        setFilter("");
        if (latest.current.keyCursor === undefined) setKeyCursor(latest.current.bindings[0]?.id);
        return true;
      },
      hasFilter: () => latest.current.filter !== "",
      hasKeyRows: () => latest.current.shownBindings.length > 0,
      moveKeys(step: Step) {
        const { shownBindings: rows, keyCursor: cursor } = latest.current;
        // A cursor no row holds is drawn on the first.
        const at = Math.max(
          0,
          rows.findIndex((row) => row.id === cursor),
        );
        const next = rows[Math.max(0, Math.min(rows.length - 1, at + step))];
        if (next === undefined) return false;
        setKeyCursor(next.id);
        return true;
      },
    };
  }, [app, latest]);
  useControl(SETTINGS_PAGES, page, control);
  // The footer offers `esc` Back to the sidebar, or Back off the page, by where focus is, and the
  // moves only where there is something to move over.
  useAvailabilityReport(
    `${shownPart} ${filter === ""} ${shownBindings.length > 0} ${fields.length > 1}`,
  );

  const values = Object.fromEntries(
    fields.map((spec) => {
      const value = drafts[spec.field.key] ?? spec.value;
      return [spec.field.key, spec.field.kind === "checkbox" ? value === "true" : value];
    }),
  );
  const formFocused = isTop && shownPart === "form";
  // Once the form holds focus, a later return (as from a screen pushed over this one) keeps its field.
  useLayoutEffect(() => {
    if (formFocused && entry !== undefined) setEntry(undefined);
  }, [formFocused, entry]);

  const navGroups: readonly SectionGroup[] = groups.map((group) => ({
    title: group.title,
    items: group.sections.map((each) => ({
      key: each.key,
      label: each.label,
      ...(each.key === "statuses" && project !== null
        ? { detail: String(project.statuses.length) }
        : each.key === "keys"
          ? { detail: String(bindings.length) }
          : {}),
    })),
  }));

  const scope = isProjectSection(section.key)
    ? `Only in ${project?.name ?? ""}`
    : section.key === "agents"
      ? "The hacopa skill, in each agent's skills folder"
      : `Every project. Kept in ${shortPath(state.settingsFile)}`;

  // In the keys section the form sits above the key table and takes only its fields' room.
  const formGrows = section.key !== "keys";
  const form =
    section.fields === undefined ? null : (
      <box
        flexDirection="column"
        flexShrink={0}
        {...(formGrows ? { flexGrow: 1, flexBasis: 0 } : {})}
        // Raised while it has focus, so an open select's list is drawn over the key table.
        zIndex={formFocused ? 1 : 0}
        paddingTop={1}
      >
        <Form
          // Each section is a form of its own, opened on the values it shows.
          key={section.key}
          fields={fields.map((spec) => spec.field)}
          values={values}
          messages={messages}
          onChange={control.change}
          onSubmit={control.saveAllTyped}
          onCancel={() => {
            control.dropTyped();
            control.focus("nav");
          }}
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
          fit={!formGrows}
          arrange={(slots) => (
            <box
              flexDirection="column"
              flexShrink={0}
              {...(formGrows ? { flexGrow: 1, flexBasis: 0 } : {})}
              gap={1}
            >
              {fields.map((spec) => (
                <box
                  key={spec.field.key}
                  flexDirection="column"
                  flexShrink={0}
                  zIndex={slots.focusedKey === spec.field.key ? 1 : 0}
                >
                  {slots.field(spec.field.key, {
                    labelWidth: LABEL_WIDTH,
                    fieldWidth: FIELD_WIDTH,
                    below: <Text fg={colours.mutedText}>{spec.hint}</Text>,
                    // Every row keeps the mark's room, so a mark moves no field.
                    after:
                      mark?.key === spec.field.key ? (
                        <SaveMark key={mark.id} saving={mark.saving} />
                      ) : (
                        <SaveMark />
                      ),
                  })}
                </box>
              ))}
            </box>
          )}
        />
      </box>
    );

  let body: ReactNode = form;
  if (section.key === "keys") {
    body = (
      <box flexDirection="column" flexGrow={1} flexBasis={0}>
        {form}
        <KeysSection
          rows={shownBindings}
          filter={filter}
          onFilterChange={(text) => {
            setFilter(text);
            setKeyCursor(filterBindings(bindings, text)[0]?.id);
          }}
          cursor={keyCursor}
          onCursorChange={setKeyCursor}
          part={isTop ? shownPart : "nav"}
          onFocus={(next) => control.focus(next)}
          active={active}
        />
      </box>
    );
  } else if (section.key === "agents" && form === null) {
    body = (
      <box flexDirection="column" flexGrow={1} flexBasis={0} paddingTop={1}>
        <Text fg={colours.mutedText}>
          No coding agent was found in your home folder. hacopa skill install --agent installs the
          skill for one anyway.
        </Text>
      </box>
    );
  } else if (form === null && project !== null) {
    body = (
      <box flexDirection="column" flexGrow={1} flexBasis={0} paddingTop={1}>
        <StatusList
          app={app}
          statuses={project.statuses}
          tickets={project.tickets}
          focused={isTop && shownPart === "statuses"}
          onFocusRequest={() => setPart("statuses")}
          active={active}
        />
      </box>
    );
  }

  return (
    <box ref={page} flexDirection="row" flexGrow={1} flexBasis={0}>
      <box flexDirection="column" width={NAV_WIDTH} flexShrink={0}>
        <box flexDirection="row" height={1} flexShrink={0} paddingLeft={1}>
          <Line bold grow fg={colours.accent}>
            Settings
          </Line>
        </box>
        <SectionList
          groups={navGroups}
          cursor={section.key}
          onCursorChange={(key) => {
            const next = all.find((each) => each.key === key);
            if (next !== undefined) control.choose(next.key);
          }}
          focused={isTop && shownPart === "nav"}
          onFocusRequest={() => control.focus("nav")}
          active={active}
        />
      </box>
      <box
        flexDirection="column"
        flexGrow={1}
        flexBasis={0}
        minWidth={0}
        border={["left"]}
        borderColor={colours.border}
        paddingLeft={2}
        paddingTop={1}
      >
        <SectionTitle title={section.label} />
        <box height={1} flexShrink={0} flexDirection="row">
          <Line grow fg={colours.mutedText}>
            {scope}
          </Line>
        </box>
        {body}
      </box>
    </box>
  );
}

function KeysSection(props: {
  rows: readonly (BindingRow & { readonly first: boolean })[];
  filter: string;
  onFilterChange: (text: string) => void;
  cursor: RowKey | undefined;
  onCursorChange: (key: RowKey) => void;
  part: Part;
  onFocus: (part: Part) => void;
  active: ReactiveMatcher;
}) {
  const { rows, cursor, part, active } = props;
  const colours = useColours();
  const filterBox = useRef<BoxRenderable | null>(null);
  const tableBox = useRef<BoxRenderable | null>(null);
  useCommandLayer(SETTINGS_FILTER_LAYER, { target: filterBox, within: true, active });
  useCommandLayer(SETTINGS_KEYS_LAYER, { target: tableBox, within: true, active });
  const under = rows.find((row) => row.id === cursor) ?? rows[0];
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0} paddingTop={1}>
      <box flexDirection="row" height={1} flexShrink={0} gap={1}>
        <Line width={lineWidth(FILTER_LABEL)} fg={colours.mutedText}>
          {FILTER_LABEL}
        </Line>
        <box
          ref={filterBox}
          flexDirection="column"
          flexGrow={1}
          flexBasis={0}
          maxWidth={FIELD_WIDTH}
        >
          <TextField
            value={props.filter}
            onChange={props.onFilterChange}
            onSubmit={() => props.onFocus("keys")}
            placeholder="name, id or key"
            focused={part === "filter"}
            onFocusRequest={() => props.onFocus("filter")}
            active={active}
          />
        </box>
      </box>
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0} paddingTop={1}>
        <Table
          rows={rows}
          rowKey={(row) => row.id}
          columns={BINDING_COLUMNS}
          cursor={cursor}
          onCursorChange={props.onCursorChange}
          empty="No command matches"
          focused={part === "keys"}
          onFocusRequest={() => props.onFocus("keys")}
          active={active}
        />
      </box>
      <box height={1} flexShrink={0} flexDirection="row">
        {under === undefined ? null : (
          <Line grow fg={colours.mutedText}>
            {`${under.id}: rebind it under keyBindings`}
          </Line>
        )}
      </box>
    </box>
  );
}
