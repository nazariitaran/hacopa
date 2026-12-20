import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  checkNotStarting,
  findStatus,
  NEW_STATUS_CATEGORIES,
  type StatusRecord,
  sameStatusName,
} from "../../core/entities/status.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { STATUS_ICONS } from "../../core/icons.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { askForm, choose, confirm } from "../shell/dialogs.tsx";
import type { AppStore } from "../state/app-state.ts";
import { useIcons } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl } from "../widgets/controls.ts";
import type { FormField } from "../widgets/form.tsx";
import type { RowKey } from "../widgets/rows.tsx";
import { type Column, Table } from "../widgets/table.tsx";
import { STATUS_LIST_LAYER, STATUS_LISTS, type StatusListControl } from "./status-commands.ts";

const NAME_FIELD: FormField = { kind: "text", key: "name", label: "Name" };

const CATEGORY_FIELD: FormField = {
  kind: "select",
  key: "category",
  label: "Category",
  options: NEW_STATUS_CATEGORIES.map((category) => ({ value: category, label: category })),
};

/** The table's header. */
const CHROME_ROWS = 1;

function ticketCount(count: number): string {
  return count === 1 ? "1 ticket" : `${count} tickets`;
}

/** A refusal of the name, shown under its field. */
function nameRefused(message: string | undefined): Record<string, string> | undefined {
  return message === undefined ? undefined : { name: message };
}

function statusesOf(app: AppStore): readonly StatusRecord[] {
  return app.getState().project?.statuses ?? [];
}

/**
 * The project's statuses in order, each with its category and how many tickets it holds, the
 * starting one marked. Its commands
 * add, rename, move, remove and set the starting status through the app state; Backlog has no
 * rename and no remove.
 */
export function StatusList(props: {
  app: AppStore;
  statuses: readonly StatusRecord[];
  tickets: readonly Pick<TicketRecord, "status">[];
  focused: boolean;
  onFocusRequest: () => void;
  active: ReactiveMatcher;
}) {
  const { app, statuses, tickets, active } = props;
  const counts = useMemo(() => {
    const byStatus = new Map<number, number>();
    for (const status of statuses) {
      const held = tickets.filter((ticket) => sameStatusName(ticket.status, status.name)).length;
      byStatus.set(status.id, held);
    }
    return byStatus;
  }, [statuses, tickets]);
  const icons = useIcons();
  const box = useRef<BoxRenderable | null>(null);
  const [cursor, setShownCursor] = useState<RowKey | undefined>(statuses[0]?.id);
  // A command reads the cursor at the moment it runs, which a key just before it may have moved.
  const cursorNow = useRef(cursor);
  // Where the cursor was last seen, for a status that goes: the table keeps the cursor's place.
  const lastIndex = useRef(0);

  const control = useMemo((): StatusListControl & { setCursor(key: RowKey | undefined): void } => {
    const setCursor = (key: RowKey | undefined) => {
      cursorNow.current = key;
      setShownCursor(key);
    };
    const selected = () => {
      const all = statusesOf(app);
      const at = all.findIndex((status) => status.id === cursorNow.current);
      return all[at >= 0 ? at : Math.min(lastIndex.current, all.length - 1)];
    };
    const showRefusal = (message: string | undefined) => {
      if (message !== undefined) app.actions.showNotice(message, "error");
    };

    const add = async () => {
      const values = await askForm(app, {
        title: "Add a status",
        fields: [NAME_FIELD, CATEGORY_FIELD],
        values: { name: "", category: "unstarted" },
        submitLabel: "Add",
        submit: async (values) =>
          nameRefused(await app.actions.addStatus(String(values.name), String(values.category))),
      });
      const added =
        values === undefined ? undefined : findStatus(statusesOf(app), String(values.name));
      if (added !== undefined) setCursor(added.id);
    };

    const rename = (status: StatusRecord) =>
      askForm(app, {
        title: `Rename ${status.name}`,
        fields: [NAME_FIELD],
        values: { name: status.name },
        submitLabel: "Rename",
        submit: async (values) => {
          const name = String(values.name);
          if (name === status.name) return undefined;
          return nameRefused(await app.actions.renameStatus(status.name, name));
        },
      });

    const remove = async (status: StatusRecord) => {
      const project = app.getState().project;
      if (project === null) return;
      const held = project.tickets.filter((ticket) => sameStatusName(ticket.status, status.name));
      const others = project.statuses.filter((other) => other.id !== status.id);
      const backlog = others.find((other) => other.isFixed) ?? others[0];
      let moveTo: string | undefined;
      if (held.length === 0) {
        const sure = await confirm(app, {
          title: "Remove a status",
          body: `Remove ${status.name}? No ticket is in it.`,
          confirmLabel: "Remove",
        });
        if (!sure) return;
      } else {
        moveTo = await choose(app, {
          title: `Remove ${status.name}`,
          body: `${ticketCount(held.length)} in ${status.name} will move to:`,
          options: others.map((other) => ({ value: other.name, label: other.name })),
          initial: backlog?.name ?? "",
          confirmLabel: "Remove",
        });
        if (moveTo === undefined) return;
      }
      const at = statusesOf(app).findIndex((each) => each.id === status.id);
      const removal = await app.actions.removeStatus(status.name, moveTo);
      if (removal === undefined) return;
      const moved = removal.movedTicketIds.length;
      app.actions.showNotice(
        moved === 0
          ? `${removal.removed.name} removed`
          : `${removal.removed.name} removed; ${ticketCount(moved)} moved to ${removal.movedTo.name}`,
      );
      const left = statusesOf(app);
      setCursor(left[Math.min(Math.max(0, at), left.length - 1)]?.id);
    };

    return {
      setCursor,
      add() {
        if (app.getState().project === null) return false;
        void add();
        return true;
      },
      rename() {
        const status = selected();
        if (status === undefined || status.isFixed) return false;
        void rename(status);
        return true;
      },
      move(step: Step) {
        const all = statusesOf(app);
        const status = selected();
        const neighbour = all[all.findIndex((each) => each.id === status?.id) + step];
        if (status === undefined || neighbour === undefined) return false;
        void app.actions.moveStatusBy(status.id, step);
        return true;
      },
      remove() {
        const status = selected();
        if (status === undefined || status.isFixed) return false;
        try {
          checkNotStarting(status);
        } catch (error) {
          app.actions.showError(error);
          return true;
        }
        void remove(status);
        return true;
      },
      setStarting() {
        const status = selected();
        if (status === undefined || status.isStarting) return false;
        void app.actions.setStartingStatus(status.name).then(showRefusal);
        return true;
      },
    };
  }, [app]);
  useControl(STATUS_LISTS, box, control);
  // A status that went, as by a refresh after another process removed it, leaves the cursor on the
  // row now at its place, as the table draws it.
  useLayoutEffect(() => {
    const at = statuses.findIndex((status) => status.id === cursor);
    if (at >= 0) lastIndex.current = at;
    else control.setCursor(statuses[Math.min(lastIndex.current, statuses.length - 1)]?.id);
  }, [statuses, cursor, control]);
  useCommandLayer(STATUS_LIST_LAYER, { target: box, within: true, active });

  const columns = useMemo(
    (): readonly Column<StatusRecord>[] => [
      { id: "name", title: "Status", width: 20, shrinkTo: 8, value: (status) => status.name },
      {
        id: "category",
        title: "Category",
        width: 12,
        value: (status) => `${icons[STATUS_ICONS[status.category]]} ${status.category}`,
        tone: (status) => STATUS_TOKENS[status.category],
      },
      {
        id: "tickets",
        title: "Tickets",
        width: 7,
        align: "right",
        value: (status) => String(counts.get(status.id) ?? 0),
      },
      {
        id: "starting",
        title: "New tickets start in this status",
        width: 32,
        shrinkTo: 5,
        value: (status) => (status.isStarting ? icons.check : ""),
        tone: () => "accent",
      },
    ],
    [icons, counts],
  );

  return (
    <box
      ref={box}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      maxHeight={statuses.length + CHROME_ROWS}
    >
      <Table
        rows={statuses}
        rowKey={(status) => status.id}
        columns={columns}
        cursor={cursor}
        onCursorChange={control.setCursor}
        focused={props.focused}
        onFocusRequest={props.onFocusRequest}
        active={active}
      />
    </box>
  );
}
