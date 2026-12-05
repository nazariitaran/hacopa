import { DIAGRAM_LIMITS } from "../../../src/core/diagram/source.ts";

const { nodes, edges, groups, participants, events } = DIAGRAM_LIMITS;

/**
 * A flowchart at the node, edge and subgraph limits: a chain of tasks through nested stages,
 * with labelled edges jumping ahead and back.
 */
export function flowchartAtLimits(): string {
  const lines = ["flowchart TD"];
  const perGroup = nodes / groups;
  for (let g = 0; g < groups; g++) {
    lines.push(`  subgraph g${g} [Stage ${g}]`);
    for (let k = 0; k < perGroup; k++)
      lines.push(`    n${g * perGroup + k}[Task ${g * perGroup + k}]`);
    lines.push("  end");
  }
  let count = 0;
  for (let i = 0; i + 1 < nodes; i++, count++) lines.push(`  n${i} --> n${i + 1}`);
  for (let i = 0; count < edges; i += 3, count++)
    lines.push(`  n${i % nodes} -->|retry| n${(i + 7) % nodes}`);
  return lines.join("\n");
}

/**
 * A sequence diagram with notes, activations and blocks. Both limits at once would pass the cell
 * limit, so it is at the event limit with four participants, or at the participant limit with a
 * hundred events.
 */
export function sequenceAtLimits(at: "events" | "participants"): string {
  const people = at === "events" ? 4 : participants;
  const count = at === "events" ? events : 100;
  const lines = ["sequenceDiagram", "  autonumber"];
  for (let p = 0; p < people; p++) lines.push(`  participant p${p} as Service ${p}`);
  let made = 0;
  let open = false;
  for (let i = 0; made < count; i++) {
    const a = i % people;
    const b = (i * 7 + 3) % people;
    if (i % 25 === 0 && !open && made + 2 < count) {
      lines.push(`  loop round ${i}`);
      open = true;
    } else if (i % 25 === 20 && open) {
      lines.push("  end");
      open = false;
    } else if (i % 11 === 0) lines.push(`  Note over p${a},p${b}: step ${i}`);
    else lines.push(`  p${a}->>p${b}: call ${i}`);
    made++;
  }
  if (open) lines[lines.length - 1] = "  end";
  return lines.join("\n");
}

/**
 * Eighty nodes into one: most routes find every way into the target taken and use up their search
 * steps, so routing runs to the diagram's step budget.
 */
export function fanIn(): string {
  const lines = ["flowchart TD"];
  for (let i = 0; i < 80; i++) lines.push(`  n${i}[Step number ${i} of the long process] --> sink`);
  return lines.join("\n");
}
