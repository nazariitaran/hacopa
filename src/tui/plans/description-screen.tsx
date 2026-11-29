import type { BoxRenderable } from "@opentui/core";
import { useCallback, useState } from "react";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppState, AppStore, ProjectState, Screen } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import { useDescriptionData, useDescriptionProblems } from "../tickets/description-data.ts";
import { Reader } from "../widgets/markdown/reader.tsx";

/** The overlay's width: a reading column with its frame, narrower on a narrow screen. */
export const DESCRIPTION_WIDTH = 86;

const KEEP_FOCUS = () => {};

/** The name and the description a `description` screen shows, as the state holds them now. */
export function describedBy(
  state: AppState,
  screen: Screen,
): { readonly name: string; readonly description: string | null } | undefined {
  const project = state.project;
  if (project === null) return undefined;
  if (screen.planId !== undefined) {
    return project.plans.find((each) => each.id === screen.planId);
  }
  return project.milestones.find((each) => each.id === screen.milestoneId);
}

/**
 * The `description` overlay: a plan's or a milestone's description in a reader over the screen
 * below, as tall as it needs and the page area allows. The state closes it with its plan or
 * milestone.
 */
export function DescriptionScreen() {
  const app = useAppStore();
  const state = useAppState();
  const { screen } = useScreen();
  const project = state?.project ?? undefined;
  const shown = state === undefined ? undefined : describedBy(state, screen);
  if (app === undefined || project === undefined || shown === undefined) return null;
  return <Description app={app} project={project} {...shown} />;
}

function Description(props: {
  app: AppStore;
  project: ProjectState;
  name: string;
  description: string | null;
}) {
  const { app, project } = props;
  const { isTop, active } = useScreen();
  const colours = useColours();
  const data = useDescriptionData(app, project);
  const findProblems = useDescriptionProblems(project);
  const [rows, setRows] = useState<number | undefined>(undefined);
  const onSize = useCallback(function (this: BoxRenderable) {
    if (this.height > 0) setRows((was) => (was === this.height ? was : this.height));
  }, []);
  return (
    <box
      width="100%"
      height="100%"
      alignItems="center"
      justifyContent="center"
      onSizeChange={onSize}
    >
      <box
        width={DESCRIPTION_WIDTH}
        maxWidth="100%"
        maxHeight="100%"
        backgroundColor={colours.surface}
        flexDirection="column"
      >
        {rows === undefined ? null : (
          <Reader
            title={props.name}
            body={props.description}
            empty="No description"
            problems={findProblems}
            data={data}
            readOnly
            fitRows={rows}
            focused={isTop}
            onFocusRequest={KEEP_FOCUS}
            active={active}
          />
        )}
      </box>
    </box>
  );
}
