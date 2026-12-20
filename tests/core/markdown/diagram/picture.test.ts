import { describe, expect, test } from "bun:test";
import {
  CELL_BOLD,
  type CellPicture,
  HEAVY_LINES,
  LINE_E,
  LINE_N,
  LINE_S,
  LINE_W,
  pictureCell,
  pictureText,
} from "../../../../src/core/drawing/picture.ts";
import { ICONS } from "../../../../src/core/icons.ts";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import {
  DIAGRAM_TONE_TOKENS,
  diagramCues,
  diagramPicture,
  edgeGrid,
} from "../../../../src/core/markdown/diagram/picture.ts";
import {
  EdgeLight,
  type Focus,
  highlightOf,
  isLit,
  type Scene,
  type SceneBox,
  type SceneEdge,
  sceneBounds,
} from "../../../../src/core/markdown/diagram/scene.ts";
import type { Detail } from "../../../../src/core/markdown/diagram/source.ts";
import type { ColourToken } from "../../../../src/core/themes/tokens.ts";
import { SAMPLE_NAMES, SAMPLES, type SampleName } from "../../../fixtures/diagrams/samples.ts";

function sceneOf(source: string, detail: Detail = "full"): Scene {
  const scene = diagramOf(source, detail).scene;
  if (scene === null) throw new Error("no scene");
  return scene;
}

const sample = (name: SampleName, detail: Detail = "full") => sceneOf(SAMPLES[name], detail);

function full(scene: Scene, focus: Focus = null): CellPicture {
  return diagramPicture({
    scene,
    highlight: highlightOf(scene, focus),
    width: scene.width,
    height: scene.height,
  });
}

const FG_LETTERS: { readonly [K in ColourToken]?: string } = {
  text: "t",
  mutedText: "m",
  accent: "a",
  success: "g",
  warning: "y",
  focus: "f",
  diagramFaded: "d",
};
const BG_LETTERS: { readonly [K in ColourToken]?: string } = {
  background: " ",
  surface: "s",
  selection: "S",
};

/**
 * The picture's tokens as two grids of letters: the colour of each cell that draws something,
 * upper case when bold, and each cell's background where it is not the picture's.
 */
function tokens(picture: CellPicture): string {
  const fg: string[] = [];
  const bg: string[] = [];
  for (let y = 0; y < picture.height; y++) {
    let front = "";
    let back = "";
    for (let x = 0; x < picture.width; x++) {
      const cell = pictureCell(picture, x, y);
      const letter = FG_LETTERS[cell.fg] ?? "?";
      front +=
        cell.char === " " || cell.char === ""
          ? " "
          : (cell.attributes & CELL_BOLD) !== 0
            ? letter.toUpperCase()
            : letter;
      back += BG_LETTERS[cell.bg] ?? "?";
    }
    fg.push(front.trimEnd());
    bg.push(back.trimEnd());
  }
  return `${fg.join("\n")}\n\n${bg.join("\n")}`;
}

const trimmed = (picture: CellPicture) =>
  pictureText(picture)
    .split("\n")
    .map((row) => row.trimEnd())
    .join("\n");

function boxOf(scene: Scene, id: string): SceneBox {
  const box = scene.boxes.find((b) => b.id === id);
  if (box === undefined) throw new Error(`no box ${id}`);
  return box;
}

function edgeBetween(scene: Scene, from: string, to: string): SceneEdge {
  const edge = scene.edges.find((e) => e.from === from && e.to === to);
  if (edge === undefined) throw new Error(`no edge ${from} to ${to}`);
  return edge;
}

const towards = (dx: number, dy: number) =>
  dx > 0 ? LINE_E : dx < 0 ? LINE_W : dy > 0 ? LINE_S : LINE_N;
const opposite = (bit: number) =>
  bit === LINE_N ? LINE_S : bit === LINE_S ? LINE_N : bit === LINE_E ? LINE_W : LINE_E;

/** The direction bits the edges give each of their cells but the arrowhead's. */
function ownBits(edges: readonly SceneEdge[]): Map<string, number> {
  const bits = new Map<string, number>();
  for (const edge of edges) {
    const { cells } = edge;
    const last = edge.arrowEnd ? cells.length - 1 : cells.length;
    for (let k = 0; k < last; k++) {
      const [x, y] = cells[k] as readonly [number, number];
      let b = 0;
      const before = cells[k - 1];
      const after = cells[k + 1];
      if (before !== undefined) b |= opposite(towards(x - before[0], y - before[1]));
      if (after !== undefined) b |= towards(after[0] - x, after[1] - y);
      bits.set(`${x},${y}`, (bits.get(`${x},${y}`) ?? 0) | b);
    }
  }
  return bits;
}

describe("a diagram drawn at full size", () => {
  for (const name of SAMPLE_NAMES) {
    for (const detail of ["full", "compact"] as const) {
      test(`the ${name} sample at ${detail} detail, as text and as tokens`, () => {
        const picture = full(sample(name, detail));
        expect(trimmed(picture)).toMatchSnapshot();
        expect(tokens(picture)).toMatchSnapshot();
      });
    }
  }

  test("a window panned right and down is the same cells as the full picture", () => {
    for (const name of SAMPLE_NAMES) {
      const scene = sample(name);
      for (const focus of [null, { box: scene.boxes.find((b) => b.selectable)?.id ?? "" }]) {
        const whole = full(scene, focus);
        const left = 9;
        const top = 13;
        const window = diagramPicture({
          scene,
          highlight: highlightOf(scene, focus),
          left,
          top,
          width: 50,
          height: 30,
        });
        for (let y = 0; y < window.height; y++) {
          // The rows that stay at the top are the scene's own; the divider under them is not.
          if (scene.stickyTop > 0 && y === scene.stickyTop) continue;
          const sy = y < scene.stickyTop ? y : y + top;
          for (let x = 0; x < window.width; x++) {
            const cell = pictureCell(window, x, y);
            if (x + left < scene.width && sy < scene.height) {
              expect(cell).toEqual(pictureCell(whole, x + left, sy));
            } else expect(cell).toEqual({ char: " ", fg: "text", bg: "background", attributes: 0 });
          }
        }
      }
    }
  });

  test("a window larger than the scene, or empty, draws nothing past it", () => {
    const scene = sample("state");
    const picture = diagramPicture({ scene, width: scene.width + 5, height: scene.height + 2 });
    for (let x = scene.width; x < picture.width; x++) {
      expect(pictureCell(picture, x, 4).char).toBe(" ");
    }
    expect(diagramPicture({ scene, width: 0, height: 10 }).chars).toEqual([]);
  });
});

describe("an ER diagram", () => {
  const BAR = { top: "╪", bottom: "╪", left: "╫", right: "╫" } as const;
  const CROWS_FOOT = { top: "∧", bottom: "∨", left: "<", right: ">" } as const;
  type Side = keyof typeof BAR;
  const sideOf = ([x, y]: readonly [number, number], box: SceneBox): Side =>
    y < box.y ? "top" : y >= box.y + box.h ? "bottom" : x < box.x ? "left" : "right";
  /** Nearest the box the maximum, then the minimum. */
  const expected = (words: string, side: Side): [string, string] => {
    const many = words.endsWith("more");
    const optional = words.startsWith("zero");
    return [many ? CROWS_FOOT[side] : BAR[side], optional ? "○" : BAR[side]];
  };
  const cell = (picture: CellPicture, at: readonly [number, number] | undefined) =>
    at === undefined ? "" : pictureCell(picture, at[0], at[1]).char;

  for (const detail of ["full", "compact"] as const) {
    test(`at ${detail} detail, both ends of every relationship carry its marks, on every side a line meets a box`, () => {
      const scene = sample("er", detail);
      const picture = full(scene);
      const sides = new Set<Side>();
      expect(scene.edges).toHaveLength(13);
      for (const edge of scene.edges) {
        const [, from = "", to = ""] = /: (.+) to (.+)$/.exec(edge.detail ?? "") ?? [];
        const { cells } = edge;
        const n = cells.length;
        for (const [near, far, id, words] of [
          [cells[0], cells[1], edge.from, from],
          [cells[n - 1], cells[n - 2], edge.to, to],
        ] as const) {
          if (near === undefined || far === undefined || id === null) throw new Error("no end");
          const side = sideOf(near, boxOf(scene, id));
          sides.add(side);
          expect([cell(picture, near), cell(picture, far)]).toEqual(expected(words, side));
        }
        expect(n).toBeGreaterThanOrEqual(4);
      }
      expect([...sides].sort()).toEqual(["bottom", "left", "right", "top"]);
    });
  }

  test("a marked line joins the box at both ends, by its side's junction or the divider's cross, and has no arrowhead", () => {
    const scene = sample("er");
    const JUNCTION = { top: "┴", bottom: "┬", left: "┤", right: "├" } as const;
    const ends = scene.edges.flatMap((edge) => {
      expect(edge.arrowEnd).toBe(false);
      return [
        { edge, end: edge.cells[0], id: edge.from },
        { edge, end: edge.cells[edge.cells.length - 1], id: edge.to },
      ];
    });
    const borderOf = (end: readonly [number, number], box: SceneBox) => {
      const [x, y] = end;
      const side = sideOf(end, box);
      const at: readonly [number, number] =
        side === "top"
          ? [x, y + 1]
          : side === "bottom"
            ? [x, y - 1]
            : side === "left"
              ? [x + 1, y]
              : [x - 1, y];
      return { side, at, divider: side !== "top" && side !== "bottom" && at[1] === box.y + 2 };
    };
    const picture = full(scene);
    let crosses = 0;
    for (const { end, id } of ends) {
      if (end === undefined || id === null) throw new Error("no end");
      const { side, at, divider } = borderOf(end, boxOf(scene, id));
      expect(cell(picture, at)).toBe(divider ? "┼" : JUNCTION[side]);
      if (divider) crosses++;
    }
    expect(crosses).toBeGreaterThan(0);
    expect(trimmed(picture)).not.toMatch(/[▲▶▼◀]/);

    // Focused, the box's junctions are heavy, the divider's cross too.
    const onDivider = ends.find(({ end, id }) => {
      if (end === undefined || id === null) return false;
      return borderOf(end, boxOf(scene, id)).divider;
    });
    if (onDivider?.end === undefined || onDivider.id === null) throw new Error("no cross");
    const focused = full(scene, { box: onDivider.id });
    expect(cell(focused, borderOf(onDivider.end, boxOf(scene, onDivider.id)).at)).toBe("╋");
  });

  test("a non-identifying relationship is dashed between its marks, an identifying one solid", () => {
    const scene = sample("er");
    const picture = full(scene);
    const middle = (edge: SceneEdge) =>
      edge.cells
        .slice(2, -2)
        .map((at) => cell(picture, at))
        .join("");
    const places = edgeBetween(scene, "CUSTOMER", "ORDER");
    expect(places.dashed).toBe(true);
    expect(middle(places)).toMatch(/^[┆┄╭╮╰╯┼]+$/);
    const contains = edgeBetween(scene, "ORDER", "ORDER_LINE");
    expect(contains.dashed).toBe(false);
    expect(middle(contains)).toMatch(/^[│─╭╮╰╯┼]+$/);
  });

  test("an entity: its name, a divider across the box, and its attributes in aligned columns", () => {
    const scene = sample("er");
    const order = boxOf(scene, "ORDER");
    const rows = trimmed(full(scene))
      .split("\n")
      .slice(order.y, order.y + order.h)
      .map((row) => row.slice(order.x + 1, order.x + order.w - 1));
    expect(rows).toEqual([
      "─────────────────────────┴──────────────────────",
      "                     ORDER                      ",
      "────────────────────────────────────────────────",
      " uuid       id           PK                     ",
      " uuid       customer_id  FK                     ",
      " uuid       address_id   FK  shipping address   ",
      " string     status           placed, paid, sent ",
      " int        total_cents                         ",
      " timestamp  placed_at                           ",
      "───────────────┬────────────┬───────────────────",
    ]);
    const picture = full(scene);
    expect(cell(picture, [order.x, order.y + 2])).toBe("├");
    expect(cell(picture, [order.x + order.w - 1, order.y + 2])).toBe("┤");
    const at = (x: number, y: number) => pictureCell(picture, x, y);
    expect([at(order.x + 2, order.y + 3).fg, at(order.x + 13, order.y + 3).fg]).toEqual([
      "text",
      "text",
    ]);
    expect([at(order.x + 26, order.y + 3).fg, at(order.x + 30, order.y + 5).fg]).toEqual([
      "mutedText",
      "mutedText",
    ]);
  });

  test("compact detail keeps names and keys, and leaves out types and comments", () => {
    const scene = sample("er", "compact");
    const order = boxOf(scene, "ORDER");
    const rows = trimmed(full(scene))
      .split("\n")
      .slice(order.y + 3, order.y + order.h - 1)
      .map((row) => row.slice(order.x + 1, order.x + order.w - 1));
    expect(rows).toEqual([
      " id           PK ",
      " customer_id  FK ",
      " address_id   FK ",
      " status          ",
      " total_cents     ",
      " placed_at       ",
    ]);
  });

  test("focused, an entity is heavy, divider too, and says its name and attribute count; a relationship says it in words", () => {
    const scene = sample("er");
    const order = boxOf(scene, "ORDER");
    expect(order.detail).toBe("ORDER: 6 attributes");
    const picture = full(scene, { box: "ORDER" });
    expect(cell(picture, [order.x, order.y + 2])).toBe("┣");
    expect(cell(picture, [order.x + 1, order.y + 2])).toBe("━");
    const places = edgeBetween(scene, "CUSTOMER", "ORDER");
    expect(places.detail).toBe("CUSTOMER places ORDER: exactly one to zero or more");
    const lit = full(scene, { edge: places.id });
    for (const k of [0, 1, places.cells.length - 2, places.cells.length - 1]) {
      const [x, y] = places.cells[k] ?? [0, 0];
      expect([pictureCell(lit, x, y).fg, pictureCell(lit, x, y).attributes & CELL_BOLD]).toEqual([
        "focus",
        CELL_BOLD,
      ]);
    }
  });
});

describe("a focus", () => {
  test("a focused box: heavy border, its edges lit and drawn alone, its neighbours bright, the rest faded", () => {
    const scene = sample("flowchart");
    const picture = full(scene, { box: "pay" });
    const pay = boxOf(scene, "pay");
    const corners = [
      [pay.x, pay.y, "┏"],
      [pay.x + pay.w - 1, pay.y, "┓"],
      [pay.x, pay.y + pay.h - 1, "┗"],
      [pay.x + pay.w - 1, pay.y + pay.h - 1, "┛"],
    ] as const;
    for (const [x, y, char] of corners) {
      expect(pictureCell(picture, x, y)).toMatchObject({ char, fg: "focus", bg: "selection" });
    }
    expect(pictureCell(picture, pay.x, pay.y + 1).char).toBe("┃");
    expect(pictureCell(picture, pay.x + 2, pay.y + 1)).toMatchObject({
      fg: "text",
      bg: "selection",
      attributes: CELL_BOLD,
    });

    const out = scene.edges.filter((e) => e.from === "pay");
    const into = scene.edges.filter((e) => e.to === "pay");
    expect(out.length).toBeGreaterThan(0);
    expect(into.length).toBeGreaterThan(1);
    const lit = ownBits([...out, ...into]);
    for (const [edges, token] of [
      [out, "accent"],
      [into, "warning"],
    ] as const) {
      for (const edge of edges) {
        edge.cells.forEach(([x, y], k) => {
          const cell = pictureCell(picture, x, y);
          expect(cell.fg).toBe(token);
          if (k === edge.cells.length - 1) expect("▲▶▼◀").toContain(cell.char);
          // No stub of a faded edge joins a lit one.
          else expect(cell.char).toBe(HEAVY_LINES[lit.get(`${x},${y}`) ?? 0] ?? "");
        });
      }
    }

    for (const id of ["paid", "stock", "wait"]) {
      const box = boxOf(scene, id);
      expect(pictureCell(picture, box.x, box.y).fg).toBe(DIAGRAM_TONE_TOKENS[box.tone]);
    }
    const cart = boxOf(scene, "cart");
    expect(pictureCell(picture, cart.x, cart.y)).toMatchObject({
      fg: "diagramFaded",
      bg: "surface",
    });
    expect(pictureCell(picture, cart.x + 2, cart.y + 1)).toMatchObject({
      fg: "diagramFaded",
      attributes: 0,
    });
    const [fx, fy] = edgeBetween(scene, "cart", "stock").cells[1] ?? [0, 0];
    expect(pictureCell(picture, fx, fy)).toMatchObject({ char: "│", fg: "diagramFaded" });
    const frame = boxOf(scene, "group:payment");
    expect(pictureCell(picture, frame.x, frame.y)).toMatchObject({ fg: "diagramFaded" });
  });

  test("a focused stadium and diamond keep their sides, with heavy tops and bottoms", () => {
    const scene = sceneOf("flowchart TD\n  start([Start]) --> ok{Ready?}");
    const rows = (id: string) => {
      const box = boxOf(scene, id);
      return pictureText(full(scene, { box: id }))
        .split("\n")
        .slice(box.y, box.y + box.h)
        .map((row) => row.slice(box.x, box.x + box.w));
    };
    expect(rows("start")).toEqual(["┏━━━━━━━┓", "( Start )", "┗━━━┳━━━┛"]);
    expect(rows("ok")).toEqual(["╱━━━━━━━━╲", "< Ready? >", "╲━━━━━━━━╱"]);
  });

  test("a focused edge is lit and drawn alone, and its ends are bright", () => {
    const scene = sample("flowchart");
    const edge = edgeBetween(scene, "stock", "pay");
    const picture = full(scene, { edge: edge.id });
    const bits = ownBits([edge]);
    edge.cells.forEach(([x, y], k) => {
      const cell = pictureCell(picture, x, y);
      expect(cell.fg).toBe("focus");
      if (k < edge.cells.length - 1)
        expect(cell.char).toBe(HEAVY_LINES[bits.get(`${x},${y}`) ?? 0] ?? "");
    });
    const label = edge.label;
    if (label === undefined) throw new Error("no label");
    expect(pictureCell(picture, label.x, label.y)).toMatchObject({
      fg: "focus",
      attributes: CELL_BOLD,
    });
    for (const id of ["stock", "pay"]) {
      const box = boxOf(scene, id);
      expect(pictureCell(picture, box.x, box.y).fg).toBe(DIAGRAM_TONE_TOKENS[box.tone]);
    }
    const cart = boxOf(scene, "cart");
    expect(pictureCell(picture, cart.x, cart.y).fg).toBe("diagramFaded");
  });

  test("with no focus, edges are muted, labels plain, and boxes in their tones on the surface", () => {
    const scene = sample("flowchart");
    const picture = full(scene);
    const edge = edgeBetween(scene, "stock", "pay");
    const [x, y] = edge.cells[1] ?? [0, 0];
    expect(pictureCell(picture, x, y)).toMatchObject({ fg: "mutedText", bg: "background" });
    const label = edge.label;
    if (label === undefined) throw new Error("no label");
    expect(pictureCell(picture, label.x, label.y)).toMatchObject({ fg: "text", attributes: 0 });
    const stock = boxOf(scene, "stock");
    expect(pictureCell(picture, stock.x + 1, stock.y)).toMatchObject({
      char: "─",
      fg: "warning",
      bg: "surface",
    });
  });
});

describe("a sequence diagram", () => {
  test("panned down, it keeps its participants on the top rows", () => {
    const scene = sample("sequence");
    const whole = full(scene);
    const top = 30;
    const picture = diagramPicture({ scene, top, width: scene.width, height: 20 });
    const rows = pictureText(picture).split("\n");
    const wholeRows = pictureText(whole).split("\n");
    expect(scene.stickyTop).toBe(3);
    for (let y = 0; y < scene.stickyTop; y++) expect(rows[y]).toBe(wholeRows[y]);
    expect(rows[1]).toContain("Customer");
    expect(rows[1]).toContain("Payment provider");
    for (let y = scene.stickyTop + 1; y < picture.height; y++) {
      expect(rows[y]).toBe(wholeRows[y + top]);
    }
  });

  test("panned down, a divider runs under its participants; at the top, none does", () => {
    const scene = sample("sequence");
    const panned = diagramPicture({ scene, top: 30, width: 40, height: 10 });
    for (let x = 0; x < 40; x++) {
      expect(pictureCell(panned, x, scene.stickyTop)).toEqual({
        char: "─",
        fg: "border",
        bg: "background",
        attributes: 0,
      });
    }
    const atTop = diagramPicture({ scene, width: 40, height: 10 });
    expect(pictureText(atTop).split("\n")[scene.stickyTop]).not.toContain("─");
    const flowchart = sample("flowchart");
    const notSticky = diagramPicture({ scene: flowchart, top: 30, width: 40, height: 10 });
    expect(pictureText(notSticky)).toBe(
      pictureText(full(flowchart))
        .split("\n")
        .slice(30, 40)
        .map((row) => row.slice(0, 40))
        .join("\n"),
    );
  });

  test("an activation bar is heavy in its participant's tone, and fades with it", () => {
    const scene = sample("sequence");
    const bar = scene.edges.find((e) => e.heavy === true && e.from === "K");
    if (bar === undefined) throw new Error("no bar");
    const [x, y] = bar.cells[2] ?? [0, 0];
    expect(pictureCell(full(scene), x, y)).toMatchObject({ char: "┃", fg: "accent" });
    const message = scene.edges.find((e) => e.selectable && e.from === "C");
    if (message === undefined) throw new Error("no message");
    expect(pictureCell(full(scene, { edge: message.id }), x, y)).toMatchObject({
      char: "┃",
      fg: "diagramFaded",
    });
    expect(pictureCell(full(scene, { box: "K" }), x, y)).toMatchObject({ fg: "accent" });
  });
});

describe("the edge grid", () => {
  const line = (id: string, cells: [number, number][], layer: number): SceneEdge => ({
    id,
    from: null,
    to: null,
    cells,
    dashed: false,
    arrowEnd: false,
    layer,
    selectable: false,
  });
  const scene = (edges: SceneEdge[]): Scene => ({
    width: 5,
    height: 5,
    boxes: [],
    edges,
    texts: [],
    stickyTop: 0,
    navigation: "boxes",
  });
  const vertical = line(
    "down",
    [
      [2, 0],
      [2, 1],
      [2, 2],
      [2, 3],
      [2, 4],
    ],
    0,
  );
  const across = (layer: number, from = 0): SceneEdge =>
    line(
      "across",
      [
        [from, 2],
        [from + 1, 2],
        [from + 2, 2],
      ],
      layer,
    );
  const glyphAt = (s: Scene, x: number, y: number) =>
    pictureCell(diagramPicture({ scene: s, width: 5, height: 5 }), x, y).char;

  test("in one layer, edges that cross join", () => {
    expect(glyphAt(scene([vertical, across(0, 1)]), 2, 2)).toBe("┼");
  });

  test("a higher layer replaces what is under it, except where it starts", () => {
    expect(glyphAt(scene([vertical, across(1, 1)]), 2, 2)).toBe("─");
    expect(glyphAt(scene([vertical, across(1, 2)]), 2, 2)).toBe("├");
  });

  test("only the window's cells are stored", () => {
    const s = scene([vertical, across(0, 1)]);
    const grid = edgeGrid(s, highlightOf(s, null), { left: 2, top: 1, width: 2, height: 2 });
    expect(grid.mask).toHaveLength(4);
    expect([...grid.mask]).toEqual([LINE_N | LINE_S, 0, LINE_N | LINE_E | LINE_S | LINE_W, LINE_W]);
    expect(isLit(grid.light[0] ?? 0)).toBe(false);
    expect(grid.light[0]).toBe(EdgeLight.plain);
  });
});

describe("labels", () => {
  const hostile = [
    "flowchart TD",
    '  a["\u001b[31mred\u001b[0m alert \u001b]8;;http://x\u0007link\u001b]8;;\u0007"] --> b["漢字のラベル"]',
    '  b -->|"\u0007bell\u0008"| c["party 🎉 time 👩‍👩‍👧"]',
    "  c --> d[plain]",
  ].join("\n");

  test("escape sequences and control characters draw as plain text", () => {
    const scene = sceneOf(hostile);
    const picture = full(scene);
    for (const char of picture.chars) {
      for (const c of char) {
        const code = c.codePointAt(0) ?? 0;
        expect(code < 0x20 || (code >= 0x7f && code <= 0x9f)).toBe(false);
      }
    }
    const text = pictureText(picture);
    expect(text).toContain("red alert");
    expect(text).toContain("link");
    expect(text).toContain("bell");
    expect(text).not.toContain("[31m");
  });

  test("CJK and emoji take two cells each and stay within their boxes", () => {
    const scene = sceneOf(hostile);
    const picture = full(scene);
    for (const id of ["a", "b", "c", "d"]) {
      const box = boxOf(scene, id);
      for (let y = box.y + 1; y < box.y + box.h - 1; y++) {
        expect(pictureCell(picture, box.x, y).char).toBe("│");
        expect(pictureCell(picture, box.x + box.w - 1, y).char).toBe("│");
      }
    }
    const b = boxOf(scene, "b");
    const row = pictureText(picture).split("\n")[b.y + 1] ?? "";
    expect(row).toContain("漢字のラベル");
    const start = [...picture.chars.slice((b.y + 1) * picture.width)].indexOf("漢");
    expect(picture.chars[(b.y + 1) * picture.width + start + 1]).toBe("");
    const c = boxOf(scene, "c");
    expect(pictureText(picture).split("\n")[c.y + 1]).toContain("party 🎉 time 👩‍👩‍👧");
  });

  test("a label wider than its box is cut with an ellipsis, never splitting a wide grapheme", () => {
    const box: SceneBox = {
      id: "n",
      x: 0,
      y: 0,
      w: 8,
      h: 3,
      shape: "rect",
      tone: "node",
      lines: [{ text: "漢字漢字漢字" }],
      selectable: true,
    };
    const scene: Scene = {
      width: 8,
      height: 3,
      boxes: [box],
      edges: [],
      texts: [],
      stickyTop: 0,
      navigation: "boxes",
    };
    expect(trimmed(diagramPicture({ scene, width: 8, height: 3 }))).toBe(
      ["┌──────┐", "│ 漢…  │", "└──────┘"].join("\n"),
    );
  });

  test("a wide grapheme cut by the window's edge is a blank", () => {
    const scene = sceneOf(hostile);
    const b = boxOf(scene, "b");
    const whole = full(scene);
    const start = [...whole.chars.slice((b.y + 1) * whole.width)].indexOf("漢");
    const picture = diagramPicture({ scene, left: start + 1, width: 10, height: scene.height });
    expect(pictureCell(picture, 0, b.y + 1).char).toBe(" ");
    expect(pictureCell(picture, 1, b.y + 1).char).toBe("字");
  });
});

describe("built scenes", () => {
  const box = (
    id: string,
    shape: SceneBox["shape"],
    x: number,
    y: number,
    w: number,
    h: number,
  ): SceneBox => ({
    id,
    x,
    y,
    w,
    h,
    shape,
    tone: "node",
    lines: [],
    selectable: true,
  });
  const edge = (from: string, cells: [number, number][]): SceneEdge => ({
    id: `from:${from}`,
    from,
    to: null,
    cells,
    dashed: false,
    arrowEnd: false,
    layer: 0,
    selectable: true,
  });
  const scene = (boxes: SceneBox[], edges: SceneEdge[], texts: Scene["texts"] = []): Scene => ({
    width: 16,
    height: 8,
    boxes,
    edges,
    texts,
    stickyTop: 0,
    navigation: "boxes",
  });
  const rows = (s: Scene, focus: Focus = null) => trimmed(full(s, focus)).split("\n");

  test("an edge label or free text holding a tab or newline draws whole, as spaces", () => {
    const labelled: SceneEdge = {
      ...edge("a", [
        [0, 0],
        [1, 0],
      ]),
      label: { text: "a\tb", x: 2, y: 2 },
    };
    const s = scene([], [labelled], [{ x: 2, y: 4, text: "c\nd", tone: "group" }]);
    const drawn = rows(s);
    expect(drawn[2]).toBe("  a b");
    expect(drawn[4]).toBe("  c d");
  });

  test("an edge leaving a cylinder's side on its lid line crosses it", () => {
    const s = scene(
      [box("db", "cylinder", 2, 1, 8, 5)],
      [
        edge("db", [
          [10, 2],
          [11, 2],
          [12, 2],
        ]),
      ],
    );
    expect(rows(s)[2]).toBe("  ├──────┼───");
    expect(rows(s, { box: "db" })[2]).toBe("  ┣━━━━━━╋━━━");
  });

  test("an edge leaving a person's top at its head keeps the head", () => {
    const s = scene(
      [box("p", "person", 2, 3, 9, 3)],
      [
        edge("p", [
          [6, 2],
          [6, 1],
          [6, 0],
        ]),
      ],
    );
    expect(rows(s)[3]).toBe("  ╭───●───╮");
    expect(rows(s, { box: "p" })[3]).toBe("  ┏━━━●━━━┓");
  });
});

describe("overflow cues", () => {
  const icons = ICONS.unicode;

  test("appear only on the sides where the scene continues, in accent bold, using the icon set", () => {
    const scene = sample("flowchart");
    const b = sceneBounds(scene);
    const width = 40;
    const height = 16;

    // Whole scene fits: no cues.
    const whole = diagramPicture({
      scene,
      left: b.x,
      top: b.y,
      width: b.w,
      height: b.h,
      bounds: b,
      icons,
    });
    for (const cue of [icons.moreLeft, icons.moreRight, icons.moreUp, icons.moreDown]) {
      expect(pictureText(whole)).not.toContain(cue);
    }

    // Top-left corner: only right and bottom cues.
    const origin = diagramPicture({ scene, left: b.x, top: b.y, width, height, bounds: b, icons });
    expect(pictureText(origin)).not.toContain(icons.moreLeft);
    expect(pictureText(origin)).not.toContain(icons.moreUp);
    expect(pictureText(origin)).toContain(icons.moreRight);
    expect(pictureText(origin)).toContain(icons.moreDown);
    const rightRow = Math.floor((height - 2) / 2);
    expect(pictureCell(origin, width - 1, rightRow)).toEqual({
      char: icons.moreRight,
      fg: "accent",
      bg: "background",
      attributes: CELL_BOLD,
    });
    const downCol = Math.floor((width - 2) / 2);
    expect(pictureCell(origin, downCol, height - 1)).toEqual({
      char: icons.moreDown,
      fg: "accent",
      bg: "background",
      attributes: CELL_BOLD,
    });
    // Corner stays blank.
    expect(pictureCell(origin, width - 1, height - 1).char).toBe(" ");

    // Middle: all four cues.
    const mid = diagramPicture({
      scene,
      left: b.x + 5,
      top: b.y + 5,
      width,
      height,
      bounds: b,
      icons,
    });
    for (const cue of [icons.moreLeft, icons.moreRight, icons.moreUp, icons.moreDown]) {
      expect(pictureText(mid)).toContain(cue);
    }
    expect(pictureCell(mid, 0, Math.floor((1 + (height - 2)) / 2))).toMatchObject({
      char: icons.moreLeft,
      fg: "accent",
      attributes: CELL_BOLD,
    });
    expect(pictureCell(mid, Math.floor((1 + (width - 2)) / 2), 0)).toMatchObject({
      char: icons.moreUp,
      fg: "accent",
      attributes: CELL_BOLD,
    });

    // Far bottom-right: only left and top cues.
    const far = diagramPicture({
      scene,
      left: b.x + b.w - width,
      top: b.y + b.h - height,
      width,
      height,
      bounds: b,
      icons,
    });
    expect(pictureText(far)).toContain(icons.moreLeft);
    expect(pictureText(far)).toContain(icons.moreUp);
    expect(pictureText(far)).not.toContain(icons.moreRight);
    expect(pictureText(far)).not.toContain(icons.moreDown);

    // Nerd Font icons are used when given.
    const nerd = ICONS["nerd-font"];
    const nerdMid = diagramPicture({
      scene,
      left: b.x + 5,
      top: b.y + 5,
      width,
      height,
      bounds: b,
      icons: nerd,
    });
    for (const cue of [nerd.moreLeft, nerd.moreRight, nerd.moreUp, nerd.moreDown]) {
      expect(pictureText(nerdMid)).toContain(cue);
    }
  });

  test("on a sequence diagram panned down, the up cue sits centred on the divider row", () => {
    const scene = sample("sequence");
    const b = sceneBounds(scene);
    const width = 40;
    const height = 16;
    const panned = diagramPicture({
      scene,
      left: b.x,
      top: 20,
      width,
      height,
      bounds: b,
      icons,
    });
    const midCol = Math.floor((width - 2) / 2);
    expect(pictureCell(panned, midCol, scene.stickyTop)).toEqual({
      char: icons.moreUp,
      fg: "accent",
      bg: "background",
      attributes: CELL_BOLD,
    });
    expect(pictureCell(panned, midCol - 1, scene.stickyTop).char).toBe(" ");
    expect(pictureCell(panned, midCol + 1, scene.stickyTop).char).toBe(" ");
    expect(pictureCell(panned, 1, scene.stickyTop)).toMatchObject({ char: "─", fg: "border" });
    expect(pictureText(panned)).toContain(icons.moreDown);
    expect(pictureText(panned)).toContain(icons.moreRight);

    const atTop = diagramPicture({ scene, left: b.x, top: 0, width, height, bounds: b, icons });
    expect(pictureText(atTop)).not.toContain(icons.moreUp);
    expect(pictureText(atTop)).toContain(icons.moreDown);
  });

  test("narrow or short windows keep the far cue over the near one, and cues centre on the drawn area", () => {
    const scene = sample("flowchart");
    const b = sceneBounds(scene);
    expect(diagramCues(scene, b, { left: b.x + 5, top: b.y + 5, width: 1, height: 1 })).toEqual({
      left: -1,
      right: 0,
      top: -1,
      bottom: 0,
    });
    const wide = diagramPicture({
      scene,
      left: b.x,
      top: b.y,
      width: b.w + 40,
      height: 10,
      bounds: b,
      icons,
    });
    expect(pictureCell(wide, Math.floor((b.w - 1) / 2), 9).char).toBe(icons.moreDown);
    const tall = diagramPicture({
      scene,
      left: b.x,
      top: b.y,
      width: 20,
      height: b.h + 20,
      bounds: b,
      icons,
    });
    expect(pictureCell(tall, 19, Math.floor((b.h - 1) / 2)).char).toBe(icons.moreRight);
    expect(
      diagramCues(scene, { x: 0, y: 0, w: 0, h: 0 }, { left: 0, top: 0, width: 10, height: 10 }),
    ).toEqual({ left: -1, right: -1, top: -1, bottom: -1 });
  });

  test("on a sequence diagram with only one row under the participants, the down cue sits on the divider", () => {
    const scene = sample("sequence");
    const b = sceneBounds(scene);
    const width = b.w + 10;
    // Height equal to stickyTop leaves no scrolling rows for vertical cues.
    expect(
      diagramCues(scene, b, { left: b.x, top: 20, width, height: scene.stickyTop }),
    ).toMatchObject({ top: -1, bottom: -1 });
    // One row under stickyTop: down cue wins and sits on the divider without erasing the rest of it.
    const tight = diagramPicture({
      scene,
      left: b.x,
      top: 20,
      width,
      height: scene.stickyTop + 1,
      bounds: b,
      icons,
    });
    const midCol = Math.floor((b.w - 1) / 2);
    expect(pictureCell(tight, midCol, scene.stickyTop)).toMatchObject({
      char: icons.moreDown,
      fg: "accent",
      attributes: CELL_BOLD,
    });
    expect(pictureCell(tight, 0, scene.stickyTop)).toMatchObject({ char: "─", fg: "border" });
    expect(pictureCell(tight, width - 1, scene.stickyTop)).toMatchObject({
      char: "─",
      fg: "border",
    });
  });

  test("a wide grapheme split by a side cue is blanked cleanly", () => {
    const scene = sceneOf('flowchart TD\n  a["漢字漢字漢字"] --> b["漢字漢字漢字"]');
    const b = sceneBounds(scene);
    const box = boxOf(scene, "a");
    const whole = full(scene);
    const start = [...whole.chars.slice((box.y + 1) * whole.width)].indexOf("漢");
    // Left cue at column 0 covers the first cell of 漢, so column 1 becomes a blank instead of "".
    const cutLeft = diagramPicture({
      scene,
      left: start,
      top: b.y,
      width: 10,
      height: b.h,
      bounds: b,
      icons,
    });
    expect(pictureCell(cutLeft, 0, box.y + 1 - b.y).char).toBe(" ");
    expect(pictureCell(cutLeft, 1, box.y + 1 - b.y).char).toBe(" ");
    expect(pictureCell(cutLeft, 2, box.y + 1 - b.y).char).toBe("字");
    // Right cue covers the second cell of 漢 at the right edge, blanking its first cell too.
    const width = start - b.x + 2;
    const cutRight = diagramPicture({
      scene,
      left: b.x,
      top: b.y,
      width,
      height: b.h,
      bounds: b,
      icons,
    });
    expect(pictureCell(cutRight, width - 2, box.y + 1 - b.y).char).toBe(" ");
  });
});
