import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef, useState } from "react";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { StartChoices } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import { Button } from "../widgets/button.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { Form, type FormField, type FormValues } from "../widgets/form.tsx";
import { List } from "../widgets/list.tsx";
import type { RowKey } from "../widgets/rows.tsx";
import { Line, Text } from "../widgets/text.tsx";
import { START_PAGES } from "./commands.ts";

type Part = "create" | "list" | "link";

const FIELDS: readonly FormField[] = [{ kind: "text", key: "name", label: "Name" }];
const NO_CHOICES: StartChoices = { defaultName: "", projects: [], dataFolder: "" };
/** Rows the project list shows before it scrolls. */
const LIST_ROWS = 8;

/**
 * Shown when the working directory opens no project: a form that creates one here, under the name
 * `hacopa init` would give it, and a list of the projects the folder can be linked to. The name
 * field has focus first; `escape` leaves the form, so `q` quits.
 */
export function StartPage() {
  const colours = useColours();
  const app = useAppStore();
  const { projects, defaultName, dataFolder } = useAppState()?.start ?? NO_CHOICES;
  const { isTop, active } = useScreen();
  const target = useRef<BoxRenderable | null>(null);
  const [part, setPart] = useState<Part | null>("create");
  const [values, setValues] = useState<FormValues>({ name: defaultName });
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  const [cursor, setCursor] = useState<RowKey | undefined>(projects[0]);
  // One create or link at a time, so a second enter cannot race the first.
  const busy = useRef(false);

  const parts: readonly Part[] = projects.length === 0 ? ["create"] : ["create", "list", "link"];

  const once = (work: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    work().finally(() => {
      busy.current = false;
    });
  };
  const create = (submitted: FormValues) =>
    once(async () => {
      const message = await app?.actions.createProject(String(submitted.name ?? ""));
      setMessages(message === undefined ? {} : { name: message });
    });
  const link = (name: RowKey | undefined) => {
    if (name !== undefined) once(async () => app?.actions.linkProject(String(name)));
  };

  const latest = useLatest({ part, parts, cursor, link });
  const control = useMemo(
    () => ({
      next() {
        const { part: now, parts: all } = latest.current;
        const at = now === null ? -1 : all.indexOf(now);
        setPart(all[(at + 1) % all.length] ?? "create");
      },
      canStep(step: Step) {
        const { part: now, parts: all } = latest.current;
        return now !== null && all[all.indexOf(now) + step] !== undefined;
      },
      step(step: Step) {
        const { part: now, parts: all } = latest.current;
        const next = now === null ? undefined : all[all.indexOf(now) + step];
        if (next === undefined) return false;
        setPart(next);
        return true;
      },
      link() {
        const { part: now, cursor: chosen, link: run } = latest.current;
        if (now !== "list" || chosen === undefined) return false;
        run(chosen);
        return true;
      },
    }),
    [latest],
  );
  useControl(START_PAGES, target, control);

  const has = (which: Part) => isTop && part === which;
  return (
    <box
      ref={target}
      focusable
      focused={isTop && part === null}
      flexDirection="column"
      flexGrow={1}
      gap={1}
    >
      <box flexDirection="column" flexShrink={0}>
        <Line fg={colours.mutedText}>No project opens this folder.</Line>
        <Text fg={colours.mutedText}>
          {`Nothing is written to this folder: projects live in ${dataFolder}.`}
        </Text>
      </box>
      <box flexDirection="column" flexShrink={0}>
        <Line fg={colours.accent}>Create a project here</Line>
        <Form
          fields={FIELDS}
          values={values}
          onChange={(key, value) => setValues((was) => ({ ...was, [key]: value }))}
          messages={messages}
          onSubmit={create}
          onCancel={() => setPart(projects.length === 0 ? null : "list")}
          submitLabel="Create"
          focused={has("create")}
          onFocusRequest={() => setPart("create")}
          active={active}
        />
      </box>
      <box flexDirection="column" flexShrink={0}>
        <Line fg={colours.accent}>Or link this folder to a project</Line>
        {projects.length === 0 ? (
          <Line fg={colours.mutedText}>There are no projects to link to yet.</Line>
        ) : (
          <>
            <box height={Math.min(projects.length, LIST_ROWS) + 2} flexShrink={0}>
              <List
                title="Projects"
                items={projects}
                itemKey={(name) => name}
                label={(name) => name}
                cursor={cursor}
                onCursorChange={setCursor}
                focused={has("list")}
                onFocusRequest={() => setPart("list")}
                active={active}
              />
            </box>
            <box flexDirection="row" height={1} flexShrink={0}>
              <Button
                label="Link"
                onPress={() => link(latest.current.cursor)}
                focused={has("link")}
                onFocusRequest={() => setPart("link")}
                active={active}
              />
            </box>
          </>
        )}
      </box>
    </box>
  );
}
