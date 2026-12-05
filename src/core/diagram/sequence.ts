import type { Cell, Scene, SceneBox, SceneEdge, SceneText, Tone } from "./scene.ts";
import { DIAGRAM_LIMITS, Findings, overLimit, type SourceLines, unquote } from "./source.ts";
import { fit, oneLine, textWidth, wrap } from "./text.ts";

/**
 * Mermaid's sequence diagram: participants and actors, every arrow form, activations, notes,
 * blocks and autonumber. No search is needed to lay one out: participants are columns and every
 * event takes the next rows. A gap between two lifelines holds the widest label that spans it.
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
export const MESSAGE_WIDTH = 60;
const NOTE_WIDTH = 30;
const NOTE_LINES = 8;
const FRAME_LABEL_WIDTH = 60;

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

const MARGIN = 2;
const HEADER_H = 3;
const MIN_BOX_W = 10;

interface OpenBlock {
  readonly type: string;
  readonly text: string;
  readonly top: number;
  readonly level: number;
  min: number;
  max: number;
  depth: number;
  readonly dividers: Array<{ y: number; text: string }>;
}

/** An edge whose cells are made only once the scene is known to fit, shifted by `dx`. */
interface Pending {
  readonly edge: Omit<SceneEdge, "cells">;
  readonly cells: (dx: number) => Cell[];
}

/** Lays out a sequence diagram, or gives null when it would have more than `maxCells` cells. */
export function sequenceScene(
  model: SequenceModel,
  maxCells = Number.POSITIVE_INFINITY,
): Scene | null {
  const { participants, events, numbered } = model;
  const index = new Map(participants.map((p, i) => [p.id, i]));
  const column = (id: string) => index.get(id) ?? 0;
  const boxW = participants.map((p) => Math.max(MIN_BOX_W, textWidth(p.label) + 4));
  const n = participants.length;
  const widthAt = (i: number) => boxW[i] ?? MIN_BOX_W;

  // Widths: the gap between neighbours, then what each message, self-message and note asks for.
  const gap = participants.map((_, i) =>
    i + 1 < n ? Math.ceil(widthAt(i) / 2) + 3 + Math.ceil(widthAt(i + 1) / 2) : 0,
  );
  const need: Array<{ a: number; b: number; width: number }> = [];
  const texts = new Map<SequenceEvent, string>();
  const noteLines = new Map<SequenceEvent, string[]>();
  let count = 0;
  for (const event of events) {
    if (event.kind === "message") {
      count++;
      const text = fit(numbered ? `${count}. ${event.text}` : event.text, MESSAGE_WIDTH);
      texts.set(event, text);
      const a = column(event.from);
      const b = column(event.to);
      const width = textWidth(text);
      if (a === b) need.push({ a, b: a + 1, width: width + 9 });
      else need.push({ a: Math.min(a, b), b: Math.max(a, b), width: width + 6 });
    } else if (event.kind === "note") {
      const parts = unquote(event.text).split(/<br\s*\/?>|\\n/i);
      let lines = parts.flatMap((part) => wrap(part, NOTE_WIDTH));
      if (lines.length === 0) lines = [""];
      if (lines.length > NOTE_LINES) {
        lines = lines.slice(0, NOTE_LINES);
        lines[NOTE_LINES - 1] = fit(`${lines[NOTE_LINES - 1] ?? ""}…`, NOTE_WIDTH);
      }
      noteLines.set(event, lines);
      let widest = 0;
      for (const line of lines) widest = Math.max(widest, textWidth(line));
      const width = widest + 6;
      const a = column(event.at[0] ?? "");
      if (event.side === "right") need.push({ a, b: a + 1, width: width + 2 });
      else if (event.side === "left" && a > 0) need.push({ a: a - 1, b: a, width: width + 2 });
      else if (event.at.length > 1) {
        const b = column(event.at[1] ?? "");
        need.push({ a: Math.min(a, b), b: Math.max(a, b), width: width - 4 });
      }
    }
  }
  need.sort((p, q) => p.b - p.a - (q.b - q.a));
  for (const { a, b, width } of need) {
    if (b >= n || b <= a) continue;
    let have = 0;
    for (let k = a; k < b; k++) have += gap[k] ?? 0;
    const short = width - have;
    if (short <= 0) continue;
    const span = b - a;
    for (let k = a; k < b; k++) {
      gap[k] = (gap[k] ?? 0) + Math.floor(short / span) + (k - a < short % span ? 1 : 0);
    }
  }
  const cx: number[] = [];
  for (let i = 0; i < n; i++) {
    cx.push(i === 0 ? MARGIN + Math.floor(widthAt(0) / 2) : (cx[i - 1] ?? 0) + (gap[i - 1] ?? 0));
  }
  const xOf = (id: string) => cx[column(id)] ?? 0;

  const boxes: SceneBox[] = participants.map((p, i) => ({
    id: p.id,
    x: (cx[i] ?? 0) - Math.floor(widthAt(i) / 2),
    y: 0,
    w: widthAt(i),
    h: HEADER_H,
    shape: p.actor ? "person" : "rect",
    tone: p.actor ? "person" : "node",
    lines: [{ text: p.label }],
    selectable: true,
    sticky: true,
    detail: `${p.actor ? "actor" : "participant"} ${p.label}`,
  }));
  const labelOf = (id: string) => participants[column(id)]?.label ?? id;
  const blockFrames: Array<{ level: number; box: SceneBox }> = [];
  const notes: SceneBox[] = [];
  const edges: Pending[] = [];
  const free: SceneText[] = [];
  const active = new Map<string, number[]>();
  const bars: Array<{ who: string; from: number; to: number }> = [];
  const activate = (who: string, row: number) => active.set(who, [...(active.get(who) ?? []), row]);
  const deactivate = (who: string, row: number) => {
    const from = active.get(who)?.pop();
    if (from !== undefined) bars.push({ who, from, to: row });
  };

  const open: OpenBlock[] = [];
  const touch = (a: number, b = a) => {
    for (const block of open) {
      block.min = Math.min(block.min, a, b);
      block.max = Math.max(block.max, a, b);
    }
  };

  let y = HEADER_H + 1;
  let messages = 0;
  for (const event of events) {
    if (event.kind === "message") {
      const a = column(event.from);
      const b = column(event.to);
      const text = texts.get(event) ?? "";
      touch(a, b);
      const detail = `${labelOf(event.from)} → ${labelOf(event.to)}: ${event.text}`;
      const base = { from: event.from, to: event.to, dashed: event.dashed, arrowEnd: event.arrow };
      const shared = { layer: 2, selectable: true, detail } as const;
      const row = y;
      if (a === b) {
        const x = cx[a] ?? 0;
        edges.push({
          edge: { id: `msg:${messages++}`, ...base, ...shared, label: { text, x: x + 6, y: row } },
          cells: (dx) => {
            const cells: Cell[] = [];
            for (let k = 0; k <= 4; k++) cells.push([x + dx + k, row]);
            cells.push([x + dx + 4, row + 1]);
            for (let k = 3; k >= 1; k--) cells.push([x + dx + k, row + 1]);
            return cells;
          },
        });
      } else {
        const dir = b > a ? 1 : -1;
        const start = cx[a] ?? 0;
        const end = (cx[b] ?? 0) - dir;
        const left = Math.min(cx[a] ?? 0, cx[b] ?? 0);
        const width = Math.abs((cx[b] ?? 0) - (cx[a] ?? 0));
        const lx = left + Math.max(1, Math.floor((width - textWidth(text)) / 2));
        edges.push({
          edge: { id: `msg:${messages++}`, ...base, ...shared, label: { text, x: lx, y: row } },
          cells: (dx) => {
            const cells: Cell[] = [];
            for (let x = start; x !== end; x += dir) cells.push([x + dx, row + 1]);
            cells.push([end + dx, row + 1]);
            return cells;
          },
        });
      }
      if (event.activate) activate(event.to, y + 1);
      if (event.deactivate) deactivate(event.from, y + 1);
      y += 3;
    } else if (event.kind === "note") {
      const lines = noteLines.get(event) ?? [""];
      let widest = 0;
      for (const line of lines) widest = Math.max(widest, textWidth(line));
      const w = widest + 4;
      const first = event.at[0] ?? "";
      const last = event.at[event.at.length - 1] ?? first;
      const a = column(first);
      const b = column(last);
      const h = lines.length + 2;
      const body = lines.map((text) => ({ text, style: "body" as const }));
      const note = (x: number, width: number): SceneBox => ({
        id: `note:${y}`,
        x,
        y,
        w: width,
        h,
        shape: "note",
        tone: "note",
        lines: body,
        selectable: false,
      });
      if (event.side === "right") {
        notes.push(note(xOf(first) + 2, w));
        touch(a);
      } else if (event.side === "left") {
        notes.push(note(xOf(first) - 1 - w, w));
        touch(a);
      } else {
        const mid = Math.round((xOf(first) + xOf(last)) / 2);
        const width = Math.max(w, Math.abs(xOf(last) - xOf(first)) + 6);
        notes.push(note(mid - Math.floor(width / 2), width));
        touch(a, b);
      }
      y += h + 1;
    } else if (event.kind === "activate") activate(event.who, y);
    else if (event.kind === "deactivate") deactivate(event.who, y - 1);
    else if (event.kind === "open") {
      open.push({
        type: event.type,
        text: event.text,
        top: y,
        level: open.length,
        min: Number.POSITIVE_INFINITY,
        max: Number.NEGATIVE_INFINITY,
        depth: 0,
        dividers: [],
      });
      y += 2;
    } else if (event.kind === "else") {
      open[open.length - 1]?.dividers.push({ y, text: event.text });
      y += 2;
    } else {
      const block = open.pop();
      if (block === undefined) continue;
      const parent = open[open.length - 1];
      if (parent !== undefined) parent.depth = Math.max(parent.depth, block.depth + 1);
      blockFrames.push({ level: block.level, box: blockFrame(block, y, cx, boxW, edges, free) });
      y += 2;
    }
  }
  const bottom = y;
  for (const [who, rows] of active) {
    for (const from of rows) bars.push({ who, from, to: bottom - 1 });
  }
  // An activation with nothing after it has no rows to draw.
  const drawn = bars.filter((bar) => bar.to >= bar.from);

  participants.forEach((p, i) => {
    const x = cx[i] ?? 0;
    edges.push({
      edge: {
        id: `life:${p.id}`,
        from: p.id,
        to: null,
        dashed: true,
        arrowEnd: false,
        layer: 0,
        selectable: false,
        tone: "line",
      },
      cells: (dx) => verticalLine(x + dx, HEADER_H, bottom - 1),
    });
  });
  drawn.forEach((bar, k) => {
    const x = xOf(bar.who);
    edges.push({
      edge: {
        id: `bar:${k}`,
        from: bar.who,
        to: null,
        dashed: false,
        arrowEnd: false,
        layer: 1,
        heavy: true,
        tone: boxes[column(bar.who)]?.tone ?? "node",
        selectable: false,
      },
      cells: (dx) => verticalLine(x + dx, bar.from, bar.to),
    });
  });

  blockFrames.sort((p, q) => p.level - q.level);
  const frames = [...blockFrames.map((f) => f.box), ...notes];
  let right = 0;
  let left = 0;
  for (const box of [...boxes, ...frames]) right = Math.max(right, box.x + box.w);
  for (const frame of frames) left = Math.min(left, frame.x - MARGIN);
  for (const { edge } of edges) {
    if (edge.label !== undefined) {
      right = Math.max(right, edge.label.x + textWidth(edge.label.text));
    }
  }
  for (const text of free) right = Math.max(right, text.x + textWidth(text.text));
  const dx = -left;
  const width = right + MARGIN + dx;
  // Checked before any cell is made: within the other limits, notes and dividers alone can make a
  // scene of millions of cells.
  if (width * bottom > maxCells) return null;
  const shift = <T extends { readonly x: number }>(item: T): T =>
    dx === 0 ? item : { ...item, x: item.x + dx };
  return {
    width,
    height: bottom,
    boxes: [...frames, ...boxes].map(shift),
    edges: edges.map(({ edge, cells }) => ({
      ...edge,
      cells: cells(dx),
      ...(edge.label === undefined ? {} : { label: shift(edge.label) }),
    })),
    texts: free.map(shift),
    stickyTop: HEADER_H,
    navigation: "messages",
  };
}

function blockFrame(
  block: OpenBlock,
  bottomRow: number,
  cx: readonly number[],
  boxW: readonly number[],
  edges: Pending[],
  texts: SceneText[],
): SceneBox {
  const min = Number.isFinite(block.min) ? block.min : 0;
  const max = Number.isFinite(block.max) ? block.max : 0;
  const pad = 2 + block.depth * 2;
  const x = (cx[min] ?? 0) - Math.floor((boxW[min] ?? 0) / 2) - pad + 2;
  const tone: Tone = "group";
  const label = fit(
    oneLine(block.text === "" ? block.type : `${block.type} · ${block.text}`),
    FRAME_LABEL_WIDTH,
  );
  const dividers = block.dividers.map((divider) => ({
    y: divider.y,
    text: fit(oneLine(divider.text), FRAME_LABEL_WIDTH),
  }));
  // The frame holds its own label on its top border and each divider's on its line.
  let x2 = (cx[max] ?? 0) + Math.ceil((boxW[max] ?? 0) / 2) + pad + 4;
  x2 = Math.max(x2, x + textWidth(label) + 6);
  for (const divider of dividers) x2 = Math.max(x2, x + textWidth(divider.text) + 6);
  for (const divider of dividers) {
    const row = divider.y;
    edges.push({
      edge: {
        id: `else:${row}`,
        from: null,
        to: null,
        dashed: true,
        arrowEnd: false,
        layer: 0,
        selectable: false,
        tone,
      },
      cells: (dx) => {
        const cells: Cell[] = [];
        for (let col = x + 1; col < x2 - 1; col++) cells.push([col + dx, row]);
        return cells;
      },
    });
    if (divider.text !== "") {
      texts.push({ x: x + 2, y: row, text: ` ${divider.text} `, tone, bold: true });
    }
  }
  return {
    id: `block:${block.top}`,
    x,
    y: block.top,
    w: x2 - x,
    h: bottomRow - block.top + 1,
    shape: "frame",
    tone,
    lines: [{ text: label }],
    selectable: false,
  };
}

/** The cells of a vertical line at `x` from row `from` to row `to`, both included. */
function verticalLine(x: number, from: number, to: number): Cell[] {
  const cells: Cell[] = [];
  for (let row = from; row <= to; row++) cells.push([x, row]);
  return cells;
}
