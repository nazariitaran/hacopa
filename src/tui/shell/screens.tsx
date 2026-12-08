import type { ReactNode } from "react";
import { layerKind } from "../commands/registry.ts";
import { DIAGRAM_LAYER, DIAGRAM_SOURCE_LAYER } from "../diagrams/diagram-commands.ts";
import { DiagramScreen } from "../diagrams/diagram-screen.tsx";
import { DiagramSourceScreen } from "../diagrams/source-screen.tsx";
import { DocScreen } from "../docs/doc-screen.tsx";
import { DOCS_TABS, DocsPage } from "../docs/docs-page.tsx";
import { DOC_EDITOR_LAYER } from "../docs/editor-commands.ts";
import { PageEditorScreen } from "../docs/page-editor.tsx";
import { SyntaxScreen } from "../docs/syntax-screen.tsx";
import { INBOX_TABS, InboxPage } from "../inbox/inbox-page.tsx";
import { MilestoneScreen } from "../milestones/milestone-screen.tsx";
import { MilestonesPage } from "../milestones/milestones-page.tsx";
import { PLAN_FORM_LAYER, PLANS_LAYER } from "../plans/commands.ts";
import { DescriptionScreen } from "../plans/description-screen.tsx";
import { DESCRIPTION_LAYER, PLAN_LAYER } from "../plans/plan-commands.ts";
import { PlanFormScreen } from "../plans/plan-form.tsx";
import { PlanScreen } from "../plans/plan-screen.tsx";
import { PlansPage } from "../plans/plans-page.tsx";
import { SettingsScreen } from "../settings/settings-screen.tsx";
import { StartPage } from "../start/start-page.tsx";
import type { AppState, AppStore, ScreenKind } from "../state/app-state.ts";
import { isDocsView } from "../state/docs.ts";
import { isInboxFilter } from "../state/inbox.ts";
import { isTicketView, TICKET_VIEWS } from "../state/tickets.ts";
import { TicketDetail } from "../tickets/ticket-detail.tsx";
import { TicketFormScreen } from "../tickets/ticket-form.tsx";
import { TICKET_VIEW_DEFINITIONS, TicketsPage } from "../tickets/tickets-page.tsx";
import type { Tab } from "../widgets/tabs.tsx";
import { CommandPaletteScreen } from "./command-palette.tsx";
import { DialogScreen } from "./dialogs.tsx";
import { HelpScreen } from "./help.tsx";

export interface ScreenDefinition {
  readonly title: string;
  /**
   * The screen's command layer, active only while it is on top. A `page:` screen covers the page
   * area; an `overlay:` screen is drawn over the screen below, which shows around it.
   */
  readonly layer: `page:${string}` | `overlay:${string}`;
  /** A page with a tab in the header. */
  readonly tab?: boolean;
  /** A screen of its own rather than a part of the page under it: the header lights no tab for it. */
  readonly apart?: boolean;
  /** The page's views, drawn in the header while the page is on show. */
  readonly views?: ScreenViews;
  readonly Component: () => ReactNode;
}

/** A page's views as tabs: which is on show, read from the app state, and how to show another. */
export interface ScreenViews {
  readonly tabs: readonly Tab[];
  readonly selected: (state: AppState) => string;
  readonly select: (app: AppStore, key: string) => void;
}

/** What each kind of screen on the stack draws. */
export type ScreenSet = { readonly [K in ScreenKind]: ScreenDefinition };

export function isOverlay(definition: ScreenDefinition): boolean {
  return layerKind(definition.layer) === "overlay";
}

export const APP_SCREENS: ScreenSet = {
  docs: {
    title: "Docs",
    layer: "page:docs",
    tab: true,
    views: {
      tabs: DOCS_TABS,
      selected: (state) => state.docsPage.view,
      select(app, key) {
        if (isDocsView(key)) app.actions.showDocsView(key);
      },
    },
    Component: DocsPage,
  },
  tickets: {
    title: "Tickets",
    layer: "page:tickets",
    tab: true,
    views: {
      tabs: TICKET_VIEWS.map((key) => ({ key, label: TICKET_VIEW_DEFINITIONS[key].label })),
      selected: (state) => state.ticketsPage.view,
      select(app, key) {
        if (isTicketView(key)) app.actions.showTicketsView(key);
      },
    },
    Component: TicketsPage,
  },
  milestones: {
    title: "Milestones",
    layer: "page:milestones",
    tab: true,
    Component: MilestonesPage,
  },
  plans: {
    title: "Plans",
    layer: PLANS_LAYER,
    tab: true,
    Component: PlansPage,
  },
  inbox: {
    title: "Inbox",
    layer: "page:inbox",
    tab: true,
    views: {
      tabs: INBOX_TABS,
      selected: (state) => state.inboxPage.filter,
      select(app, key) {
        if (isInboxFilter(key)) app.actions.filterInbox(key);
      },
    },
    Component: InboxPage,
  },
  start: { title: "Start", layer: "page:start", Component: StartPage },
  dialog: { title: "Dialog", layer: "overlay:dialog", Component: DialogScreen },
  palette: { title: "Commands", layer: "overlay:palette", Component: CommandPaletteScreen },
  help: { title: "Help", layer: "overlay:help", Component: HelpScreen },
  settings: { title: "Settings", layer: "page:settings", apart: true, Component: SettingsScreen },
  ticket: { title: "Ticket", layer: "page:ticket", Component: TicketDetail },
  "ticket-form": { title: "Ticket form", layer: "page:ticket-form", Component: TicketFormScreen },
  doc: { title: "Page", layer: "page:doc", Component: DocScreen },
  "doc-editor": { title: "Page editor", layer: DOC_EDITOR_LAYER, Component: PageEditorScreen },
  milestone: { title: "Milestone", layer: "page:milestone", Component: MilestoneScreen },
  plan: { title: "Plan", layer: PLAN_LAYER, Component: PlanScreen },
  "plan-form": { title: "Plan form", layer: PLAN_FORM_LAYER, Component: PlanFormScreen },
  description: { title: "Description", layer: DESCRIPTION_LAYER, Component: DescriptionScreen },
  diagram: { title: "Diagram", layer: DIAGRAM_LAYER, Component: DiagramScreen },
  "diagram-source": {
    title: "Diagram source",
    layer: DIAGRAM_SOURCE_LAYER,
    Component: DiagramSourceScreen,
  },
  syntax: { title: "Syntax reference", layer: "page:syntax", Component: SyntaxScreen },
};
