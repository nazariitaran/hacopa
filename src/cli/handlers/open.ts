import { type OpenKind, openTarget, resolveOpenTarget } from "../../core/open-target.ts";
import { refCandidates } from "../refs.ts";
import type { Call, CommandOutput } from "../registry.ts";

/**
 * An open command run without a terminal, as by an agent: it checks that the thing exists, so the
 * line can be handed to the user to run in a terminal.
 */
export async function openCheck(call: Call, kind: OpenKind): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const target = openTarget(kind, call.arg("ref"));
  const { id, name } = resolveOpenTarget(target, await refCandidates(project, kind));
  const what = kind === "ticket" ? `ticket #${id}` : `${kind} "${name}"`;
  return {
    value: { kind, id, name },
    text: `run it in a terminal to open ${what} in the TUI`,
  };
}
