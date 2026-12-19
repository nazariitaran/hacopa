import type { AppState, Screen } from "../state/app-state.ts";
import { drawnDiagram } from "../state/diagram-view.ts";
import { isOverlay, type ScreenSet } from "./screens.tsx";

/**
 * What a screen shows, by name: the ticket, page, milestone or plan it is on, a diagram's title or
 * kind, else its title.
 */
export function screenName(screen: Screen, state: AppState, screens: ScreenSet): string {
  const project = state.project;
  const { kind } = screen;
  const ticket = project?.tickets.find((each) => each.id === screen.ticketId);
  const page = project?.pages.find((each) => each.id === screen.pageId);
  const milestone = project?.milestones.find((each) => each.id === screen.milestoneId);
  const plan = project?.plans.find((each) => each.id === screen.planId);
  if (kind === "ticket" && ticket !== undefined) return `#${ticket.id} ${ticket.title}`;
  if (kind === "ticket-form")
    return screen.ticketId === undefined ? "New ticket" : `Edit #${screen.ticketId}`;
  if ((kind === "doc" || kind === "doc-editor") && page !== undefined) return page.name;
  if (kind === "diagram" && page !== undefined) {
    const body = project?.bodies.get(page.id)?.body ?? null;
    const shown = drawnDiagram(body, screen.diagram ?? -1);
    if (shown !== undefined) return shown.name;
  }
  if (kind === "milestone" && milestone !== undefined) return milestone.name;
  if (kind === "plan" && plan !== undefined) return plan.name;
  if (kind === "plan" && screen.planId === undefined && milestone !== undefined) {
    return `${milestone.name} plan`;
  }
  if (kind === "plan-form") {
    if (screen.planId === undefined) return "New plan";
    return plan === undefined ? "Edit plan" : `Edit ${plan.name}`;
  }
  return screens[kind].title;
}

/**
 * The page whose tab stays lit: the nearest one under the top screen that has a tab. None while the
 * top screen, overlays aside, is one apart from the pages.
 */
export function litTab(state: AppState, screens: ScreenSet): Screen | undefined {
  const top = state.screens.findLast((screen) => !isOverlay(screens[screen.kind]));
  if (top !== undefined && screens[top.kind].apart === true) return undefined;
  return state.screens.findLast((screen) => screens[screen.kind].tab === true);
}

/**
 * The screen on show, overlays aside, when it is pushed over a page rather than a page of its own.
 */
export function pushedScreen(state: AppState, screens: ScreenSet): Screen | undefined {
  const top = state.screens.findLast((screen) => !isOverlay(screens[screen.kind]));
  return top === undefined || screens[top.kind].tab === true || top.kind === "start"
    ? undefined
    : top;
}

/** The screen `screen` was opened from, overlays aside: the one on show once it closes. */
export function screenUnder(
  screen: Screen,
  state: AppState,
  screens: ScreenSet,
): Screen | undefined {
  const at = state.screens.findIndex((each) => each.id === screen.id);
  return state.screens.slice(0, at).findLast((each) => !isOverlay(screens[each.kind]));
}
