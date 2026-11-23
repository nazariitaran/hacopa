import type { ReactNode } from "react";
import { layerKind } from "../commands/registry.ts";
import { SettingsScreen } from "../settings/settings-screen.tsx";
import { StartPage } from "../start/start-page.tsx";
import type { ScreenKind } from "../state/app-state.ts";
import { useColours } from "../theme.tsx";
import { TicketDetail } from "../tickets/ticket-detail.tsx";
import { TicketFormScreen } from "../tickets/ticket-form.tsx";
import { TicketsPage } from "../tickets/tickets-page.tsx";
import { Text } from "../widgets/text.tsx";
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
  readonly Component: () => ReactNode;
}

/** What each kind of screen on the stack draws. */
export type ScreenSet = { readonly [K in ScreenKind]: ScreenDefinition };

export function isOverlay(definition: ScreenDefinition): boolean {
  return layerKind(definition.layer) === "overlay";
}

function Placeholder({ title }: { title: string }) {
  const colours = useColours();
  return <Text fg={colours.mutedText}>{title}</Text>;
}

export const APP_SCREENS: ScreenSet = {
  tickets: {
    title: "Tickets",
    layer: "page:tickets",
    tab: true,
    Component: TicketsPage,
  },
  docs: {
    title: "Docs",
    layer: "page:docs",
    tab: true,
    Component: () => <Placeholder title="Docs" />,
  },
  start: { title: "Start", layer: "page:start", Component: StartPage },
  dialog: { title: "Dialog", layer: "overlay:dialog", Component: DialogScreen },
  palette: { title: "Commands", layer: "overlay:palette", Component: CommandPaletteScreen },
  help: { title: "Help", layer: "overlay:help", Component: HelpScreen },
  settings: { title: "Settings", layer: "page:settings", Component: SettingsScreen },
  ticket: { title: "Ticket", layer: "page:ticket", Component: TicketDetail },
  "ticket-form": { title: "Ticket form", layer: "page:ticket-form", Component: TicketFormScreen },
};
