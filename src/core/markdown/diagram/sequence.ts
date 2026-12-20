import { fit, oneLine } from "../../drawing/text.ts";
import { DIAGRAM_LIMITS, Findings, overLimit, type SourceLines, unquote } from "./source.ts";

/**
 * Mermaid's sequence diagram: participants and actors, every arrow form, activations, notes,
 * blocks and autonumber. `sequence-scene.ts` lays it out.
 */

export interface Participant {
  readonly id: string;
  readonly label: string;
  readonly actor: boolean;
}

export type SequenceEvent =
  | {
      readonly kind: "message";
      readonly from: string;
      readonly to: string;
      readonly text: string;
      readonly dashed: boolean;
      readonly arrow: boolean;
      readonly activate: boolean;
      readonly deactivate: boolean;
    }
  | {
      readonly kind: "note";
      readonly at: readonly string[];
      readonly side: "over" | "left" | "right";
      readonly text: string;
    }
  | { readonly kind: "activate" | "deactivate"; readonly who: string }
  | { readonly kind: "open"; readonly type: string; readonly text: string }
  | { readonly kind: "else"; readonly text: string }
  | { readonly kind: "close" };

export interface SequenceModel {
  readonly participants: readonly Participant[];
  readonly events: readonly SequenceEvent[];
  readonly numbered: boolean;
}

export interface ParsedSequence {
  /** Null when the source passes a limit. */
  readonly model: SequenceModel | null;
  readonly findings: Findings;
  readonly title: string | null;
}

const ID = "[\\p{L}\\p{N}_]+";
const ARROWS = "<<-->>|<<->>|-->>|->>|-->|->|--x|-x|--\\)|-\\)";
const MESSAGE = new RegExp(`^(${ID})\\s*(${ARROWS})\\s*(?:([+-])\\s*)?(${ID})\\s*(?::(.*))?$`, "u");
const DECLARED = new RegExp(
  `^(?:create\\s+)?(participant|actor)\\s+(${ID})(?:\\s+as\\s+(.+))?$`,
  "u",
);
const TOGGLE = new RegExp(`^(activate|deactivate)\\s+(${ID})$`, "u");
const NOTE_PLACE = new RegExp(`^(over|left of|right of)\\s+(${ID}(?:\\s*,\\s*${ID})?)$`, "iu");
const BLOCKS = new Set(["loop", "alt", "opt", "par", "critical", "break", "rect"]);
const DIVIDERS = new Set(["else", "and", "option"]);
const SKIPPED = /^(destroy|link|links|properties|details)(\s|$)/;

export const PARTICIPANT_WIDTH = 30;

export function parseSequence(source: SourceLines): ParsedSequence {
  const findings = new Findings();
  const participants: Participant[] = [];
  const known = new Map<string, Participant>();
  const events: SequenceEvent[] = [];
  const blocks: Array<{ box: boolean; line: number }> = [];
  const active = new Map<string, number>();
  const { lines, header } = source;
  let title: string | null = null;
  let numbered = false;

  const ensure = (id: string, index: number) => {
    if (known.has(id)) return;
    if (participants.length >= DIAGRAM_LIMITS.participants) {
      findings.large(index, overLimit("participants", DIAGRAM_LIMITS.participants));
      return;
    }
    const entry = { id, label: fit(id, PARTICIPANT_WIDTH), actor: false };
    participants.push(entry);
    known.set(id, entry);
  };
  const event = (index: number, e: SequenceEvent) => {
    if (events.length >= DIAGRAM_LIMITS.events) {
      findings.large(index, overLimit("messages, notes and blocks", DIAGRAM_LIMITS.events));
      return;
    }
    events.push(e);
  };
  const activate = (who: string) => active.set(who, (active.get(who) ?? 0) + 1);
  const deactivate = (who: string, index: number): boolean => {
    const count = active.get(who) ?? 0;
    if (count === 0) {
      findings.syntax(index, `${who} is deactivated but not active`);
      return false;
    }
    active.set(who, count - 1);
    return true;
  };

  for (let index = header + 1; index < lines.length && !findings.tooLarge; index++) {
    const line = lines[index] ?? "";
    if (line === "" || SKIPPED.test(line)) continue;
    if (/^autonumber(\s|$)/.test(line)) {
      numbered = true;
      continue;
    }
    if (/^title(:|\s|$)/.test(line)) {
      const text = line.slice("title".length).replace(/^:/, "").trim();
      title = text === "" ? null : text;
      continue;
    }
    const declared = DECLARED.exec(line);
    if (declared !== null) {
      const id = declared[2] ?? "";
      const label = fit(oneLine(unquote(declared[3] ?? id)), PARTICIPANT_WIDTH) || id;
      const entry = { id, label, actor: declared[1] === "actor" };
      const at = participants.findIndex((p) => p.id === id);
      if (at >= 0) participants[at] = entry;
      else if (participants.length >= DIAGRAM_LIMITS.participants) {
        findings.large(index, overLimit("participants", DIAGRAM_LIMITS.participants));
        break;
      } else participants.push(entry);
      known.set(id, entry);
      continue;
    }
    const message = MESSAGE.exec(line);
    if (message !== null) {
      const [, from = "", op = "", sign = "", to = "", text = ""] = message;
      ensure(from, index);
      ensure(to, index);
      if (sign === "+") activate(to);
      const off = sign === "-" && deactivate(from, index);
      event(index, {
        kind: "message",
        from,
        to,
        text: oneLine(text),
        dashed: op.includes("--"),
        arrow: op.endsWith(">>") || op.endsWith("x") || op.endsWith(")"),
        activate: sign === "+",
        deactivate: off,
      });
      continue;
    }
    if (/^note\s/i.test(line)) {
      const colon = line.indexOf(":");
      const place = NOTE_PLACE.exec(line.slice(4, colon < 0 ? undefined : colon).trim());
      if (colon < 0 || place === null) {
        findings.syntax(index, "a note is `Note left of|right of|over A[, B]: text`");
        continue;
      }
      const at = (place[2] ?? "").split(",").map((id) => id.trim());
      for (const id of at) ensure(id, index);
      const where = (place[1] ?? "").toLowerCase();
      event(index, {
        kind: "note",
        at,
        side: where === "over" ? "over" : where === "left of" ? "left" : "right",
        text: line.slice(colon + 1).trim(),
      });
      continue;
    }
    const toggle = TOGGLE.exec(line);
    if (toggle !== null) {
      const who = toggle[2] ?? "";
      ensure(who, index);
      if (toggle[1] === "activate") {
        activate(who);
        event(index, { kind: "activate", who });
      } else if (deactivate(who, index)) event(index, { kind: "deactivate", who });
      continue;
    }
    const word = line.split(/\s/, 1)[0] ?? "";
    const rest = line.slice(word.length).trim();
    if (word === "box") {
      findings.note("participant boxes are not drawn");
      blocks.push({ box: true, line: index });
      continue;
    }
    if (BLOCKS.has(word)) {
      blocks.push({ box: false, line: index });
      event(index, { kind: "open", type: word, text: rest });
      continue;
    }
    if (DIVIDERS.has(word)) {
      const open = blocks[blocks.length - 1];
      if (open === undefined || open.box) findings.syntax(index, `\`${word}\` is outside a block`);
      else event(index, { kind: "else", text: rest });
      continue;
    }
    if (line === "end") {
      const open = blocks.pop();
      if (open === undefined) findings.syntax(index, "`end` closes no block");
      else if (!open.box) event(index, { kind: "close" });
      continue;
    }
    findings.syntax(index, "this line is not sequence diagram syntax hacopa reads");
  }
  if (findings.tooLarge) return { model: null, findings, title };
  for (const open of blocks) findings.syntax(open.line, "a block is never closed with `end`");
  return { model: { participants, events, numbered }, findings, title };
}
