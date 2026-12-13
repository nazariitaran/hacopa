import { shortPath } from "../../service/user-settings.ts";
import { askForm } from "../shell/dialogs.tsx";
import type { AppStore } from "../state/app-state.ts";

/** Names joined as a person lists them: "a", "a and b", "a, b and c". */
function listed(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

/**
 * Asks once whether to install the hacopa skill for the coding agents found, each ticked to begin
 * with. Any answer is stored, a cancel as no, so it is not asked again; the settings' Coding agents
 * section changes it later. Nothing is asked while no agent is found.
 */
export async function offerAgentSkill(app: AppStore): Promise<void> {
  const state = app.getState();
  if (state.user.agentSkills !== undefined) return;
  const found = state.agentTargets.filter((target) => target.found);
  if (found.length === 0) return;
  let chosen: readonly string[] = [];
  const answer = await askForm(app, {
    title: "Coding agents",
    body:
      "Install the hacopa skill, so your coding agents know how to use hacopa? It follows " +
      "hacopa's upgrades. Change it later in Settings, under Coding agents.",
    fields: found.map((target) => ({
      kind: "checkbox",
      key: target.agent,
      label: target.name,
      text: `${target.name}  ${shortPath(target.path)}`,
    })),
    values: Object.fromEntries(found.map((target) => [target.agent, true])),
    submitLabel: "Install",
    cancelLabel: "Don't install",
    submit: async (values) => {
      chosen = found
        .filter((target) => values[target.agent] === true)
        .map((target) => target.agent);
      return undefined;
    },
  });
  const ids = answer === undefined ? [] : chosen;
  const refused = await app.actions.setAgentSkills(ids);
  if (refused !== undefined) {
    app.actions.showNotice(refused, "error");
    return;
  }
  if (ids.length === 0) return;
  const names = found.filter((target) => ids.includes(target.agent)).map((target) => target.name);
  app.actions.showNotice(`Installed the hacopa skill for ${listed(names)}`);
}
