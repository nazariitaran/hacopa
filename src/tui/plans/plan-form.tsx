import type { ReactiveMatcher } from "@opentui/keymap";
import { useMemo, useRef, useState } from "react";
import type { HacopaError } from "../../core/errors.ts";
import type { MilestoneRecord } from "../../core/milestone.ts";
import { isLaneChoice, LANE_CHOICES } from "../../core/plan/lanes.ts";
import type { PlanRecord } from "../../core/plan/record.ts";
import type { TicketRecord } from "../../core/ticket.ts";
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
import { idsOf, idsText } from "../state/ticket-form.ts";
import { useColours } from "../theme.tsx";
import { pickDependencies } from "../tickets/dependency-picker.tsx";
import { useLatest } from "../widgets/controls.ts";
import { Form, type FormField, type FormValues, formChanged } from "../widgets/form.tsx";
import { Line } from "../widgets/text.tsx";
import { pickMilestones } from "./milestone-picker.tsx";
import { LANE_LABELS } from "./plans-page.tsx";

const CONFLICT_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
] as const;

type PickerSpec = Pick<Extract<FormField, { kind: "picker" }>, "describe" | "onOpen">;

interface PlanPickers {
  readonly includeMilestones: PickerSpec;
  readonly excludeMilestones: PickerSpec;
  readonly includeTickets: PickerSpec;
  readonly excludeTickets: PickerSpec;
}

function formFields(pickers: PlanPickers): readonly FormField[] {
  return [
    { kind: "text", key: "name", label: "Name" },
    {
      kind: "select",
      key: "lanes",
      label: "Lanes",
      options: LANE_CHOICES.map((lanes) => ({ value: lanes, label: LANE_LABELS[lanes] })),
    },
    {
      kind: "picker",
      key: "includeMilestones",
      label: "Include milestones",
      ...pickers.includeMilestones,
    },
    {
      kind: "picker",
      key: "excludeMilestones",
      label: "Exclude milestones",
      ...pickers.excludeMilestones,
    },
    {
      kind: "picker",
      key: "includeTickets",
      label: "Include tickets",
      ...pickers.includeTickets,
    },
    {
      kind: "picker",
      key: "excludeTickets",
      label: "Exclude tickets",
      ...pickers.excludeTickets,
    },
    { kind: "textarea", key: "description", label: "Description" },
  ];
}

/** The picked milestones in milestone order, dropping any deleted elsewhere. */
function describeMilestones(
  ids: readonly number[],
  milestones: readonly MilestoneRecord[],
): string {
  const picked = new Set(ids);
  const names = milestones
    .filter((milestone) => picked.has(milestone.id))
    .map((milestone) => milestone.name);
  return names.length === 0 ? "None" : names.join(", ");
}

/** The picked tickets as `#2 Fix the login, #3 Add tests`; an id the state lacks is unknown. */
function describeTickets(ids: readonly number[], tickets: readonly TicketRecord[]): string {
  if (ids.length === 0) return "None";
  return ids
    .map((id) => {
      const ticket = tickets.find((each) => each.id === id);
      return `#${id} ${ticket?.title ?? "unknown ticket"}`;
    })
    .join(", ");
}

function valuesOf(fields: PlanFields): FormValues {
  return {
    name: fields.name,
    description: fields.description,
    lanes: fields.lanes,
    includeMilestones: idsText(fields.includeMilestones),
    excludeMilestones: idsText(fields.excludeMilestones),
    includeTickets: idsText(fields.includeTickets),
    excludeTickets: idsText(fields.excludeTickets),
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
    includeMilestones: idsOf(text("includeMilestones")),
    excludeMilestones: idsOf(text("excludeMilestones")),
    includeTickets: idsOf(text("includeTickets")),
    excludeTickets: idsOf(text("excludeTickets")),
  };
}

function oppositeIds(values: FormValues, key: string, reason: string): Map<number, string> {
  const raw = values[key];
  const ids = typeof raw === "string" ? idsOf(raw) : [];
  return new Map(ids.map((id) => [id, reason]));
}

/**
 * The page `plan-form`: a new plan, or an edit of the plan its screen names, as the state held it
 * when the form opened. The edit is saved against that record's etag. Its milestones and tickets
 * come from the state, so one renamed or deleted elsewhere updates with the next read.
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
  // Read once: the form saves against the record it loaded, whatever the state holds since.
  const [loaded, setLoaded] = useState(props.opened);
  const [values, setValues] = useState<FormValues>(() =>
    valuesOf(planFields(props.opened, milestones)),
  );
  const latestValues = useLatest(values);
  const [openedValues, setOpenedValues] = useState(values);
  // A reload opens the form again on other values, so it is drawn afresh.
  const [generation, setGeneration] = useState(0);
  const [messages, setMessages] = useState<Readonly<Record<string, string>>>({});
  useUnsavedWork(() => formChanged(shape, openedValues, values));

  const shape = useMemo(() => {
    const canOpen = () => !busy.current && app.getState().screens.at(-1)?.id === screenId;
    const milestonePicker = (title: string, otherKey: string, reason: string): PickerSpec => ({
      describe: (value) =>
        describeMilestones(idsOf(value), app.getState().project?.milestones ?? []),
      onOpen: (value, change) => {
        if (!canOpen()) return;
        pickMilestones(app, {
          title,
          picked: idsOf(value),
          unavailable: oppositeIds(latestValues.current, otherKey, reason),
        }).then((ids) => {
          if (ids !== undefined && idsText(ids) !== value) change(idsText(ids));
        }, app.actions.showError);
      },
    });
    const ticketPicker = (title: string, otherKey: string, reason: string): PickerSpec => ({
      describe: (value) => describeTickets(idsOf(value), app.getState().project?.tickets ?? []),
      onOpen: (value, change) => {
        if (!canOpen()) return;
        pickDependencies(app, {
          editing: undefined,
          title,
          picked: idsOf(value),
          unavailable: oppositeIds(latestValues.current, otherKey, reason),
        }).then((ids) => {
          if (ids !== undefined && idsText(ids) !== value) change(idsText(ids));
        }, app.actions.showError);
      },
    });
    return formFields({
      includeMilestones: milestonePicker("Include milestones", "excludeMilestones", "excluded"),
      excludeMilestones: milestonePicker("Exclude milestones", "includeMilestones", "included"),
      includeTickets: ticketPicker("Include tickets", "excludeTickets", "excluded"),
      excludeTickets: ticketPicker("Exclude tickets", "includeTickets", "included"),
    });
  }, [app, screenId, latestValues]);

  const close = () => app.actions.closeScreen(screenId);
  const heldMilestones = () => app.getState().project?.milestones ?? milestones;

  const refuse = (error: HacopaError, fields: PlanFields) => {
    if (error.details.rule === "unknown-milestone") {
      const known = new Set(heldMilestones().map((milestone) => milestone.id));
      const prune = (raw: unknown) =>
        idsText((typeof raw === "string" ? idsOf(raw) : []).filter((id) => known.has(id)));
      setValues((was) => ({
        ...was,
        includeMilestones: prune(was.includeMilestones),
        excludeMilestones: prune(was.excludeMilestones),
      }));
    }
    const field = refusedPlanField(error, fields);
    setMessages(field === undefined ? {} : { [field]: error.message });
    if (field === undefined) app.actions.showNotice(error.message, "error");
  };

  const reload = (fresh: PlanRecord) => {
    setLoaded(fresh);
    const reloaded = valuesOf(planFields(fresh, heldMilestones()));
    setValues(reloaded);
    setOpenedValues(reloaded);
    setMessages({});
    setGeneration((was) => was + 1);
  };

  const save = async (submitted: FormValues, base: PlanRecord | undefined): Promise<void> => {
    // The milestones as the state holds them when the write is sent, which a reload reads again.
    const held = heldMilestones();
    const fields = fieldsOf(submitted);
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
