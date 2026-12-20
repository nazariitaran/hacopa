import type { ReactiveMatcher } from "@opentui/keymap";
import { useRef, useState } from "react";
import type { PlanRecord } from "../../core/entities/plan.ts";
import type { HacopaError } from "../../core/errors.ts";
import { isLaneChoice, LANE_CHOICES } from "../../core/plan/lanes.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { ask, confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore } from "../state/app-state.ts";
import {
  isEmptyPlanChange,
  newPlanOf,
  type PlanFields,
  planChangeOf,
  planFields,
  refusedPlanField,
} from "../state/plans-page.ts";
import { useColours } from "../theme.tsx";
import { Form, type FormField, type FormValues, formChanged } from "../widgets/form.tsx";
import { Line } from "../widgets/text.tsx";
import { LANE_LABELS } from "./plans-page.tsx";

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
] as const;

/** How many rows the filter's text area shows. */
const FILTER_ROWS = 3;

const FIELDS: readonly FormField[] = [
  { kind: "text", key: "name", label: "Name" },
  {
    kind: "select",
    key: "lanes",
    label: "Lanes",
    options: LANE_CHOICES.map((lanes) => ({ value: lanes, label: LANE_LABELS[lanes] })),
  },
  {
    kind: "textarea",
    key: "filter",
    label: "Filter",
    height: FILTER_ROWS,
    placeholder: 'Every ticket; or, as in: milestone = "Beta" and tag != "docs"',
  },
  { kind: "textarea", key: "description", label: "Description" },
];

function valuesOf(fields: PlanFields): FormValues {
  return {
    name: fields.name,
    description: fields.description,
    lanes: fields.lanes,
    filter: fields.filter,
  };
}

function fieldsOf(values: FormValues): PlanFields {
  const text = (key: string) => {
    const value = values[key];
    return typeof value === "string" ? value : "";
  };
  const lanes = text("lanes");
  return {
    name: text("name"),
    description: text("description"),
    lanes: isLaneChoice(lanes) ? lanes : "none",
    filter: text("filter"),
  };
}

/**
 * The page `plan-form`: a new plan, or an edit of the plan its screen names, as the state held it
 * when the form opened. The edit is saved against that record's etag.
 */
export function PlanFormScreen() {
  const app = useAppStore();
  const project = useAppState()?.project ?? undefined;
  const { screen, isTop, active } = useScreen();
  const colours = useColours();
  const { planId } = screen;
  // Read once, so a plan deleted elsewhere leaves the typed values on screen; the save says so.
  const [plan] = useState(() =>
    planId === undefined
      ? undefined
      : app?.getState().project?.plans.find((each) => each.id === planId),
  );
  if (app === undefined || project === undefined) return null;
  if (planId !== undefined && plan === undefined) {
    return <Line fg={colours.mutedText}>{`Plan ${planId} is not in the project.`}</Line>;
  }
  return <PlanForm app={app} screenId={screen.id} opened={plan} isTop={isTop} active={active} />;
}

function PlanForm(props: {
  app: AppStore;
  screenId: number;
  /** The plan as the form loaded it; undefined for a new plan. */
  opened: PlanRecord | undefined;
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, screenId, isTop, active } = props;
  const colours = useColours();
  // One save at a time; a cancel while one runs does nothing, since its write may still land.
  const busy = useRef(false);
  // Read once: the form saves against the record it loaded, whatever the state holds since.
  const [loaded, setLoaded] = useState(props.opened);
  const [values, setValues] = useState<FormValues>(() => valuesOf(planFields(props.opened)));
  const [openedValues, setOpenedValues] = useState(values);
  // A reload opens the form again on other values, so it is drawn afresh.
  const [generation, setGeneration] = useState(0);
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  useUnsavedWork(() => formChanged(FIELDS, openedValues, values));

  const close = () => app.actions.closeScreen(screenId);

  const refuse = (error: HacopaError) => {
    const field = refusedPlanField(error);
    setMessages(field === undefined ? {} : { [field]: error.message });
    if (field === undefined) app.actions.showNotice(error.message, "error");
  };

  const reload = (fresh: PlanRecord) => {
    setLoaded(fresh);
    const reloaded = valuesOf(planFields(fresh));
    setValues(reloaded);
    setOpenedValues(reloaded);
    setMessages({});
    setGeneration((was) => was + 1);
  };

  const save = async (submitted: FormValues, base: PlanRecord | undefined): Promise<void> => {
    const fields = fieldsOf(submitted);
    if (base === undefined) {
      const result = await app.actions.createPlan(newPlanOf(fields));
      if (result === undefined) return;
      if ("refused" in result) return refuse(result.refused);
      close();
      app.actions.showNotice(`plan "${result.saved.name}" created`);
      return;
    }
    const change = planChangeOf(base, fields);
    if (isEmptyPlanChange(change)) return close();
    const result = await app.actions.savePlan(base.id, change, base.etag);
    if (result === undefined) return;
    if ("saved" in result) {
      close();
      app.actions.showNotice(`plan "${result.saved.name}" saved`);
      return;
    }
    if (result.refused.code !== "conflict") return refuse(result.refused);
    const answer = await ask(app, {
      title: "Plan changed",
      body: "The plan changed after this form loaded it. Overwrite it with the form's values, reload the form with the plan's values, or keep editing?",
      buttons: CONFLICT_BUTTONS,
      initialButton: "keep",
    });
    if (answer !== "overwrite" && answer !== "reload") return;
    const fresh = await app.actions.readPlan(base.id);
    if (fresh === undefined) return;
    if (answer === "reload") return reload(fresh);
    setLoaded(fresh);
    return save(submitted, fresh);
  };

  const submit = (submitted: FormValues) => {
    if (busy.current) return;
    // An earlier refusal would show again after this submit, whatever the save comes to.
    setMessages({});
    busy.current = true;
    save(submitted, loaded)
      .catch(app.actions.showError)
      .finally(() => {
        busy.current = false;
      });
  };

  const cancel = (changed: boolean) => {
    if (busy.current) return;
    if (!changed) return close();
    confirm(app, {
      title: "Discard the changes?",
      confirmLabel: "Discard",
      cancelLabel: "Keep editing",
    }).then((yes) => {
      if (yes) close();
    }, app.actions.showError);
  };

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0} gap={1}>
      <Line fg={colours.accent}>{loaded === undefined ? "New plan" : "Edit plan"}</Line>
      <Form
        key={generation}
        fields={FIELDS}
        values={values}
        onChange={(key, value) => setValues((was) => ({ ...was, [key]: value }))}
        messages={messages}
        onSubmit={submit}
        onCancel={cancel}
        submitLabel="Save"
        cancelLabel="Cancel"
        focused={isTop}
        active={active}
      />
    </box>
  );
}
