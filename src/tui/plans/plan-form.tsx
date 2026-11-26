import type { ReactiveMatcher } from "@opentui/keymap";
import { useMemo, useRef, useState } from "react";
import type { HacopaError } from "../../core/errors.ts";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { isLaneChoice, LANE_CHOICES } from "../../core/plan/lanes.ts";
import type { PlanRecord } from "../../core/plan/record.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { ask, confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore } from "../state/app-state.ts";
import {
  isEmptyPlanChange,
  type MilestoneChoice,
  newPlanOf,
  type PlanFields,
  planChangeOf,
  planFields,
  refusedIds,
  refusedPlanField,
} from "../state/plans-page.ts";
import { useColours } from "../theme.tsx";
import { Form, type FormField, type FormValues } from "../widgets/form.tsx";
import { Line } from "../widgets/text.tsx";
import { LANE_LABELS } from "./plans-page.tsx";

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
] as const;

const IDS_PLACEHOLDER = "ticket ids, as 12, 14";

const CHOICES: readonly { value: MilestoneChoice; label: string }[] = [
  { value: "", label: "" },
  { value: "include", label: "Include" },
  { value: "exclude", label: "Exclude" },
];

/** A milestone's select is keyed by its id, so a rename elsewhere keeps its value. */
function milestoneKey(id: number): string {
  return `milestone-${id}`;
}

function formFields(milestones: readonly MilestoneRecord[]): readonly FormField[] {
  return [
    { kind: "text", key: "name", label: "Name" },
    {
      kind: "select",
      key: "lanes",
      label: "Lanes",
      options: LANE_CHOICES.map((lanes) => ({ value: lanes, label: LANE_LABELS[lanes] })),
    },
    ...milestones.map(
      (milestone): FormField => ({
        kind: "select",
        key: milestoneKey(milestone.id),
        label: milestone.name,
        options: CHOICES,
      }),
    ),
    { kind: "text", key: "include", label: "Include tickets", placeholder: IDS_PLACEHOLDER },
    { kind: "text", key: "exclude", label: "Exclude tickets", placeholder: IDS_PLACEHOLDER },
  ];
}

function valuesOf(fields: PlanFields): FormValues {
  const values: Record<string, string> = {
    name: fields.name,
    lanes: fields.lanes,
    include: fields.include,
    exclude: fields.exclude,
  };
  for (const [id, choice] of fields.milestones) values[milestoneKey(id)] = choice;
  return values;
}

/** The form's values over the milestones the state holds as it runs. */
function fieldsOf(values: FormValues, milestones: readonly MilestoneRecord[]): PlanFields {
  const text = (key: string) => {
    const value = values[key];
    return typeof value === "string" ? value : "";
  };
  const choices = new Map<number, MilestoneChoice>();
  for (const milestone of milestones) {
    const choice = text(milestoneKey(milestone.id));
    choices.set(milestone.id, choice === "include" || choice === "exclude" ? choice : "");
  }
  const lanes = text("lanes");
  return {
    name: text("name"),
    lanes: isLaneChoice(lanes) ? lanes : "none",
    milestones: choices,
    include: text("include"),
    exclude: text("exclude"),
  };
}

/**
 * The page `plan-form`: a new plan, or an edit of the plan its screen names, as the state held it
 * when the form opened. The edit is saved against that record's etag. Its milestones are the
 * state's, so one deleted elsewhere leaves the form with the next read.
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
  return (
    <PlanForm
      app={app}
      screenId={screen.id}
      opened={plan}
      milestones={project.milestones}
      isTop={isTop}
      active={active}
    />
  );
}

function PlanForm(props: {
  app: AppStore;
  screenId: number;
  /** The plan as the form loaded it; undefined for a new plan. */
  opened: PlanRecord | undefined;
  milestones: readonly MilestoneRecord[];
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, screenId, milestones, isTop, active } = props;
  const colours = useColours();
  // One save at a time; a cancel while one runs does nothing, since its write may still land.
  const busy = useRef(false);
  const shape = useMemo(() => formFields(milestones), [milestones]);
  // Read once: the form saves against the record it loaded, whatever the state holds since.
  const [loaded, setLoaded] = useState(props.opened);
  const [values, setValues] = useState<FormValues>(() =>
    valuesOf(planFields(props.opened, milestones)),
  );
  // A reload opens the form again on other values, so it is drawn afresh.
  const [generation, setGeneration] = useState(0);
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});

  const close = () => app.actions.closeScreen(screenId);
  const heldMilestones = () => app.getState().project?.milestones ?? milestones;

  const refuse = (error: HacopaError, fields: PlanFields) => {
    const field = refusedPlanField(error, fields);
    setMessages(field === undefined ? {} : { [field]: error.message });
    if (field === undefined) app.actions.showNotice(error.message, "error");
  };

  const reload = (fresh: PlanRecord) => {
    setLoaded(fresh);
    setValues(valuesOf(planFields(fresh, heldMilestones())));
    setMessages({});
    setGeneration((was) => was + 1);
  };

  const save = async (submitted: FormValues, base: PlanRecord | undefined): Promise<void> => {
    // The milestones as the state holds them when the write is sent, which a reload reads again.
    const held = heldMilestones();
    const fields = fieldsOf(submitted, held);
    if (base === undefined) {
      const result = await app.actions.createPlan(newPlanOf(fields, held));
      if (result === undefined) return;
      if ("refused" in result) return refuse(result.refused, fields);
      close();
      app.actions.showNotice(`plan "${result.saved.name}" created`);
      return;
    }
    const change = planChangeOf(base, fields, held);
    if (isEmptyPlanChange(change)) return close();
    const result = await app.actions.savePlan(base.id, change, base.etag);
    if (result === undefined) return;
    if ("saved" in result) {
      close();
      app.actions.showNotice(`plan "${result.saved.name}" saved`);
      return;
    }
    if (result.refused.code !== "conflict") return refuse(result.refused, fields);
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
    const typed = refusedIds(fieldsOf(submitted, heldMilestones()));
    if (typed !== undefined) {
      setMessages({ [typed.field]: typed.error.message });
      return;
    }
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
        fields={shape}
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
