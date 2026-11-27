import type { ReactiveMatcher } from "@opentui/keymap";
import { useRef, useState } from "react";
import { pageCheckProject } from "../../core/markdown/page-check.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { ask, confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore, PageBody } from "../state/app-state.ts";
import {
  editorText,
  pageProblems,
  reloadedNotice,
  savedNotice,
  storedText,
} from "../state/doc-editor.ts";
import { pageOf } from "../state/docs.ts";
import { useColours } from "../theme.tsx";
import { Line } from "../widgets/text.tsx";
import { TextEditor, type TextEditorHandle } from "../widgets/text-editor.tsx";

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
] as const;

export const NOTHING_TO_SAVE = "no changes to save";

/**
 * The page `doc-editor`: the source of the page its screen names, as the state held it when the
 * editor opened, saved against that body's etag. A body the state has not read yet is taken when it
 * comes.
 */
export function PageEditorScreen() {
  const app = useAppStore();
  const project = useAppState()?.project ?? null;
  const { screen, isTop, active } = useScreen();
  const colours = useColours();
  const { pageId } = screen;
  const held = pageId === undefined ? undefined : project?.bodies.get(pageId);
  const page = pageId === undefined || project === null ? undefined : pageOf(project, pageId);
  // Read once, so a refresh or a write elsewhere leaves the typed text alone; a save says so.
  const [opened, setOpened] = useState(held);
  if (opened === undefined && held !== undefined) setOpened(held);
  // A page deleted elsewhere keeps the name it last had.
  const [name, setName] = useState(page?.name);
  if (page !== undefined && page.name !== name) setName(page.name);
  if (app === undefined || pageId === undefined) return null;
  if (opened === undefined) {
    const text = page === undefined ? `Page ${pageId} is not in the project.` : "Reading the page";
    return <Line fg={colours.mutedText}>{text}</Line>;
  }
  return (
    <PageEditor
      app={app}
      screenId={screen.id}
      pageId={pageId}
      name={name ?? ""}
      opened={opened}
      isTop={isTop}
      active={active}
    />
  );
}

function PageEditor(props: {
  app: AppStore;
  screenId: number;
  pageId: number;
  name: string;
  /** The body as the editor loaded it. */
  opened: PageBody;
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, screenId, pageId, name, isTop, active } = props;
  // The record the next save checks its etag against. Key handlers read it here, set as soon as a
  // save or a reload lands, so a key that comes before the next frame sees it.
  const record = useRef(props.opened);
  // A reload opens the editor again on the page's text, so it is drawn afresh.
  const [opening, setOpening] = useState({ text: editorText(props.opened.body), generation: 0 });
  // One save at a time; a close while one runs does nothing, since its write may still land.
  const busy = useRef(false);

  const close = () => app.actions.closeScreen(screenId);
  const unchanged = (text: string) => text === editorText(record.current.body);
  const editor = useRef<TextEditorHandle | null>(null);
  useUnsavedWork(() => {
    const text = editor.current?.text();
    return text !== undefined && !unchanged(text);
  });

  const reload = (fresh: PageBody, name: string) => {
    record.current = fresh;
    setOpening((was) => ({ text: editorText(fresh.body), generation: was.generation + 1 }));
    app.actions.showNotice(reloadedNotice(name));
  };

  const save = async (text: string, base: PageBody): Promise<void> => {
    const result = await app.actions.savePageBody(pageId, storedText(text), base.etag);
    if (result === undefined) return;
    if ("saved" in result) {
      const { saved } = result;
      record.current = { etag: saved.etag, body: saved.body };
      const project = app.getState().project;
      app.actions.showNotice(
        savedNotice(
          saved.name,
          pageProblems(text, project === null ? undefined : pageCheckProject(project)),
        ),
      );
      return;
    }
    const answer = await ask(app, {
      title: "Page changed",
      body: "The page changed after this editor loaded it. Overwrite it with the editor's text, reload the editor with the page's text, or keep editing?",
      buttons: CONFLICT_BUTTONS,
      initialButton: "keep",
    });
    if (answer !== "overwrite" && answer !== "reload") return;
    const read = await app.actions.readPage(pageId);
    if (read === undefined) return;
    const fresh = { etag: read.etag, body: read.body };
    if (answer === "reload") return reload(fresh, read.name);
    // The record moves on only once the overwrite lands: until then the text is unsaved.
    return save(text, fresh);
  };

  const submit = (text: string) => {
    if (busy.current) return;
    if (unchanged(text)) {
      app.actions.showNotice(NOTHING_TO_SAVE);
      return;
    }
    busy.current = true;
    save(text, record.current)
      .catch(app.actions.showError)
      .finally(() => {
        busy.current = false;
      });
  };

  const cancel = (text: string) => {
    if (busy.current) return;
    if (unchanged(text)) return close();
    confirm(app, {
      title: "Discard the changes?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
    }).then((yes) => {
      if (yes) close();
    }, app.actions.showError);
  };

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <TextEditor
        key={opening.generation}
        text={opening.text}
        title={name}
        onSave={submit}
        onClose={cancel}
        handle={editor}
        focused={isTop}
        active={active}
      />
    </box>
  );
}
