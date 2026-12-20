import { describe, expect, test } from "bun:test";
import { pictureText } from "../../../../src/core/drawing/picture.ts";
import { textWidth } from "../../../../src/core/drawing/text.ts";
import { checkDiagram } from "../../../../src/core/markdown/diagram/check.ts";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import { type Mindmap, parseMindmap } from "../../../../src/core/markdown/diagram/mindmap.ts";
import { mindmapScene, mindmapSides } from "../../../../src/core/markdown/diagram/mindmap-scene.ts";
import { diagramPicture } from "../../../../src/core/markdown/diagram/picture.ts";
import {
  type Cell,
  highlightOf,
  type Rect,
  type Scene,
  type SceneBox,
  sceneBounds,
} from "../../../../src/core/markdown/diagram/scene.ts";
import { DIAGRAM_LIMITS, readSource } from "../../../../src/core/markdown/diagram/source.ts";
import { pick, random } from "../gen.ts";

const mindmap = (...lines: string[]) => ["mindmap", ...lines].join("\n");

function treeOf(source: string): Mindmap {
  const parsed = parseMindmap(readSource(source));
  expect(parsed.findings.problems).toEqual([]);
  if (parsed.mindmap === null) throw new Error("no mind map");
  return parsed.mindmap;
}

/** Each node as its label, indented two spaces a level under its parent. */
function outline(tree: Mindmap): string[] {
  return tree.nodes.map(
    (node) => `${"  ".repeat(node.depth)}${node.lines.map((line) => line.text).join(" / ")}`,
  );
}

const problems = (source: string) =>
  checkDiagram(source).problems.map((p) => `${p.line} ${p.rule}: ${p.message}`);

function sceneOf(source: string, collapsed: readonly string[] = []): Scene {
  const scene = mindmapScene(treeOf(source), new Set(collapsed), DIAGRAM_LIMITS.cells);
  if (scene === null) throw new Error("no scene");
  return scene;
}

const boxNamed = (scene: Scene, text: string): SceneBox => {
  const box = scene.boxes.find((b) => b.lines.map((line) => line.text).join(" ") === text);
  if (box === undefined) throw new Error(`no box ${text}`);
  return box;
};

function drawn(scene: Scene): string {
  const b = sceneBounds(scene);
  const picture = diagramPicture({ scene, width: b.w, height: b.h, left: b.x, top: b.y });
  return pictureText(picture)
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n");
}

const midRow = (box: Rect) => box.y + Math.floor((box.h - 1) / 2);

describe("reading a mind map", () => {
  test("every node shape, with or without an id", () => {
    const tree = treeOf(
      mindmap(
        "  root",
        "    a[Square]",
        "    b(Rounded)",
        "    c((Circle))",
        "    d))Bang((",
        "    e)Cloud(",
        "    f{{Hexagon}}",
        "    Plain text with spaces",
        "    [No id]",
        // Mermaid has no `(-` shape: its text keeps its hyphens.
        "    g(-10-)",
      ),
    );
    expect(tree.nodes.map((node) => [node.lines[0]?.text, node.shape])).toEqual([
      ["root", "round"],
      ["Square", "rect"],
      ["Rounded", "round"],
      ["Circle", "stadium"],
      ["Bang", "bang"],
      ["Cloud", "cloud"],
      ["Hexagon", "diamond"],
      ["Plain text with spaces", "round"],
      ["No id", "rect"],
      ["-10-", "round"],
    ]);
  });

  test("quoted text, and markdown strings drawn plain, on one line or over several", () => {
    const tree = treeOf(
      mindmap(
        "  root",
        '    a["Quoted (with brackets)"]',
        '    b["`**Bold** and *italic*`"]',
        '    c("`First line',
        '      second line`")',
        '    "`Bare markdown`"',
        "    after",
      ),
    );
    expect(outline(tree)).toEqual([
      "root",
      "  Quoted (with brackets)",
      "  Bold and italic",
      "  First line / second line",
      "  Bare markdown",
      "  after",
    ]);
  });

  test("a markdown string with no shape, on one line or several, brackets and all", () => {
    const tree = treeOf(
      mindmap(
        "  root",
        '    "`Hello (world) [x]`"',
        '    "`Line 1',
        '      Line 2`" :::urgent',
        "    after",
      ),
    );
    expect(outline(tree)).toEqual(["root", "  Hello (world) [x]", "  Line 1 / Line 2", "  after"]);
  });

  test("a markdown string with no text, or only blanks, is a problem", () => {
    expect(problems(mindmap("  root", '    "``"', '    a["`', '      `"]', "    b"))).toEqual([
      "3 syntax: a node holds no text",
      "4 syntax: a node's shape holds no text",
    ]);
  });

  test("a markdown string that closes on a later line but is no node takes its lines with it", () => {
    const source = mindmap("  root", '    a["`one', '      two`" more', "    b");
    expect(problems(source)).toEqual(["3 syntax: a node's shape is never closed with `]`"]);
    const parsed = parseMindmap(readSource(source));
    expect(outline(parsed.mindmap as Mindmap)).toEqual(["root", "  b"]);
    const trailing = mindmap("  root", '    a["`one', '      two`"] more', "    b");
    expect(problems(trailing)).toEqual(["3 syntax: this line is not mind map syntax hacopa reads"]);
  });

  test("an opener left unclosed is reported as written, the longer one first", () => {
    expect(problems(mindmap("  root", "    a((x", '    b(("`x', "    c))x"))).toEqual([
      "3 syntax: a node's shape is never closed with `))`",
      "4 syntax: a markdown string is never closed",
      "5 syntax: a node's shape is never closed with `((`",
    ]);
    // A longer opener left unclosed reads as the shorter one it starts with, as Mermaid has it.
    expect(outline(treeOf(mindmap("  root", "    a((x)")))).toEqual(["root", "  (x"]);
  });

  test("a line's parent is the nearest line above it that is indented less", () => {
    const tree = treeOf(
      mindmap(
        "root",
        "    A",
        "        B",
        // Two spaces deeper than A, two less than B: a level no line had, so under A.
        "      C",
        "         D",
        "  E",
        "     F",
      ),
    );
    expect(outline(tree)).toEqual(["root", "  A", "    B", "    C", "      D", "  E", "    F"]);
    expect(tree.nodes.map((node) => node.descendants)).toEqual([6, 3, 0, 1, 0, 1, 0]);
  });

  test("a tab counts as one space, as in Mermaid, and mixing them says so", () => {
    const source = mindmap("root", "\tA", "    B", "\t\tC");
    // B (4) is under A (1); C (2) is shallower than B, so it is under A too.
    expect(outline(treeOf(source))).toEqual(["root", "  A", "    B", "    C"]);
    expect(diagramOf(source).notes).toEqual([
      "a tab in the indentation counts as one space, as in Mermaid",
    ]);
    expect(diagramOf(mindmap("root", "\tA", "\t\tB")).notes).toEqual([]);
  });

  test("an indented root, with blank lines, comments and front matter", () => {
    const source = [
      "---",
      "title: Plans",
      "---",
      "mindmap",
      "",
      "      root %% the root",
      "  %% a comment",
      "        child",
    ].join("\n");
    expect(outline(treeOf(source))).toEqual(["root", "  child"]);
    expect(diagramOf(source).title).toBe("Plans");
  });

  test("icons and classes are read but not drawn, as notes", () => {
    const source = mindmap(
      "  root",
      "    a[A]:::urgent large",
      "    ::icon(fa fa-book)",
      "    b(B) ::icon(mdi mdi-skull)",
      "    :::quiet",
      "    C:::urgent",
    );
    expect(outline(treeOf(source))).toEqual(["root", "  A", "  B", "  C"]);
    expect(diagramOf(source).notes).toEqual(["classes are not drawn", "icons are not drawn"]);
  });

  test("problems, at their lines in the fence", () => {
    expect(
      problems(
        [
          "---",
          "title: Bad",
          "---",
          "mindmap",
          "  ::icon(fa fa-book)",
          "  root",
          "    a[never closed",
          "    b[]",
          "    c{text}",
          "    d[ok] then more",
          '    e("`never closed',
          "    ::icon(fa",
          "  second root",
          "    f((ok))",
        ].join("\n"),
      ),
    ).toEqual([
      "5 syntax: an icon or a class follows no node",
      "7 syntax: a node's shape is never closed with `]`",
      "8 syntax: a node's shape holds no text",
      "9 syntax: a hexagon is written `{{text}}`",
      "10 syntax: this line is not mind map syntax hacopa reads",
      "11 syntax: a markdown string is never closed",
      "12 syntax: an icon is never closed with `)`",
      "13 syntax: a mind map has one root: indent this node under it",
    ]);
  });

  test("a node under a second root goes under the nearest node shallower than it", () => {
    const parsed = parseMindmap(readSource(mindmap("  root", "    a", "  again", "    b")));
    expect(parsed.findings.problems.map((p) => p.line)).toEqual([4]);
    expect(outline(parsed.mindmap as Mindmap)).toEqual(["root", "  a", "  b"]);
  });

  test("a fence with only the header has nothing to draw, and no problem", () => {
    const diagram = diagramOf("mindmap\n");
    expect(diagram.kind).toBe("mindmap");
    expect(diagram.scene).toBeNull();
    expect(diagram.problems).toEqual([]);
  });
});

describe("laying out a mind map", () => {
  const SOURCE = mindmap(
    "  root((Launch))",
    "    Catalogue",
    "      Search",
    "      Reviews",
    "    Payments[Payments]",
    "      Refunds",
    "    Delivery",
    "      Couriers",
    "        Same day",
    "        Next day",
    "      Tracking",
    "    Marketing",
  );

  test("the root in the middle, its branches right then left, each growing outward", () => {
    expect(drawn(sceneOf(SOURCE))).toBe(
      [
        "                                                                                     ╭────────╮",
        "                                                                   ╭───────────╮  ╭──┤ Search │",
        " ╭──────────╮                                                   ╭──┤ Catalogue ├──┤  ╰────────╯",
        " │ Same day ├──╮  ╭──────────╮                                  │  ╰───────────╯  │  ╭─────────╮",
        " ╰──────────╯  ├──┤ Couriers ├──╮                               │                 ╰──┤ Reviews │",
        " ╭──────────╮  │  ╰──────────╯  │                               │                    ╰─────────╯",
        " │ Next day ├──╯                │  ╭──────────╮     ╭────────╮  │",
        " ╰──────────╯                   ├──┤ Delivery ├─────( Launch )──┤  ┌──────────┐     ╭─────────╮",
        "                                │  ╰──────────╯     ╰────────╯  ├──┤ Payments ├─────┤ Refunds │",
        "                  ╭──────────╮  │                               │  └──────────┘     ╰─────────╯",
        "                  │ Tracking ├──╯                               │",
        "                  ╰──────────╯                                  │  ╭───────────╮",
        "                                                                ╰──┤ Marketing │",
        "                                                                   ╰───────────╯",
      ].join("\n"),
    );
  });

  test("a branch keeps its side, chosen on the whole map, whatever is collapsed", () => {
    const tree = treeOf(SOURCE);
    expect(mindmapSides(tree)).toEqual([1, 1, -1, 1]);
  });

  test("the same map and collapsed nodes give the same scene", () => {
    expect(sceneOf(SOURCE, ["n1"])).toEqual(sceneOf(SOURCE, ["n1"]));
  });

  test("a parent is centred on its children", () => {
    const scene = sceneOf(SOURCE);
    const couriers = boxNamed(scene, "Couriers");
    const [first, last] = [boxNamed(scene, "Same day"), boxNamed(scene, "Next day")];
    expect(midRow(couriers)).toBe(Math.floor((midRow(first) + midRow(last)) / 2));
  });

  test("each first-level branch has a tone of its own, which its descendants and lines take", () => {
    const scene = sceneOf(SOURCE);
    expect(boxNamed(scene, "Launch").tone).toBe("marker");
    expect(
      ["Catalogue", "Payments", "Delivery", "Marketing"].map((name) => boxNamed(scene, name).tone),
    ).toEqual(["node", "terminal", "decision", "node"]);
    expect(boxNamed(scene, "Same day").tone).toBe("decision");
    const into = scene.edges.find((edge) => edge.to === boxNamed(scene, "Same day").id);
    expect(into?.tone).toBe("decision");
  });

  test("a collapsed node hides its descendants and shows how many on its outward side", () => {
    const scene = sceneOf(SOURCE, ["n6", "n1"]);
    const names = scene.boxes.map((box) => box.lines[0]?.text);
    expect(names).toEqual(["Launch", "Catalogue", "Payments", "Refunds", "Delivery", "Marketing"]);
    const delivery = boxNamed(scene, "Delivery");
    const catalogue = boxNamed(scene, "Catalogue");
    expect(scene.texts).toEqual([
      {
        x: catalogue.x + catalogue.w + 1,
        y: midRow(catalogue),
        text: "+2",
        tone: "node",
        bold: true,
        box: "n1",
      },
      {
        x: delivery.x - 1 - 2,
        y: midRow(delivery),
        text: "+4",
        tone: "decision",
        bold: true,
        box: "n6",
      },
    ]);
    expect(delivery.detail).toBe("Delivery · under Launch · 4 hidden");
    expect(boxNamed(sceneOf(SOURCE), "Delivery").detail).toBe(
      "Delivery · under Launch · 2 children",
    );
    // A leaf or an unknown id collapses nothing.
    expect(sceneOf(SOURCE, ["n2", "n99"])).toEqual(sceneOf(SOURCE));
  });

  test("the root collapsed shows itself alone", () => {
    const scene = sceneOf(SOURCE, ["n0"]);
    expect(scene.boxes.map((box) => box.id)).toEqual(["n0"]);
    expect(scene.edges).toEqual([]);
    expect(scene.texts.map((text) => text.text)).toEqual(["+11"]);
  });

  test("a focused node's marker stays bright; another's fades", () => {
    const scene = sceneOf(SOURCE, ["n6", "n1"]);
    const delivery = boxNamed(scene, "Delivery");
    const b = sceneBounds(scene);
    const picture = diagramPicture({
      scene,
      highlight: highlightOf(scene, { box: delivery.id }),
      width: b.w,
      height: b.h,
      left: b.x,
      top: b.y,
    });
    const colourAt = (text: { x: number; y: number } | undefined) =>
      text === undefined ? undefined : picture.fg[(text.y - b.y) * picture.width + (text.x - b.x)];
    const [catalogueMarker, deliveryMarker] = scene.texts;
    expect(colourAt(deliveryMarker)).toBe("warning");
    expect(colourAt(catalogueMarker)).toBe("diagramFaded");
  });
});

describe("any mind map, laid out with any nodes collapsed", () => {
  /** A random tree of `count` nodes as Mermaid source, in preorder, with labels of many widths. */
  function randomMap(next: () => number, count: number): string {
    const words = ["a", "bb", "ccc", "a longer label of words", "日本語", "x".repeat(30)];
    const children: number[][] = [[]];
    for (let i = 1; i < count; i++) {
      children.push([]);
      children[Math.floor(next() * i)]?.push(i);
    }
    const lines = ["mindmap"];
    const visit = (k: number, depth: number) => {
      lines.push(`${"  ".repeat(depth + 1)}n${k}[${pick(next, words)} ${k}]`);
      for (const child of children[k] ?? []) visit(child, depth + 1);
    };
    visit(0, 0);
    return lines.join("\n");
  }

  const overlap = (a: Rect, b: Rect) =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  test("boxes and markers never overlap, and every edge joins a parent's side to its child's", () => {
    const next = random(0x4d1d);
    for (let run = 0; run < 150; run++) {
      const source = randomMap(next, 2 + Math.floor(next() * 60));
      const tree = treeOf(source);
      const collapsed = new Set(tree.nodes.filter(() => next() < 0.15).map((node) => node.id));
      const scene = mindmapScene(tree, collapsed, DIAGRAM_LIMITS.cells);
      if (scene === null) throw new Error("no scene");
      const rects: Rect[] = [
        ...scene.boxes,
        ...scene.texts.map((text) => ({ x: text.x, y: text.y, w: textWidth(text.text), h: 1 })),
      ];
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i] as Rect;
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.w).toBeLessThanOrEqual(scene.width);
        expect(a.y + a.h).toBeLessThanOrEqual(scene.height);
        for (let j = i + 1; j < rects.length; j++) expect(overlap(a, rects[j] as Rect)).toBe(false);
      }

      // Shown: the root and every node whose ancestors are all open.
      const shown = tree.nodes.filter((node) => {
        for (let at = node.parent; at >= 0; at = tree.nodes[at]?.parent ?? -1) {
          if (collapsed.has(tree.nodes[at]?.id ?? "")) return false;
        }
        return true;
      });
      expect(scene.boxes.map((box) => box.id)).toEqual(shown.map((node) => node.id));
      const byId = new Map(scene.boxes.map((box) => [box.id, box]));
      const edges = shown.filter((node) => node.parent >= 0);
      expect(scene.edges.map((edge) => [edge.from, edge.to])).toEqual(
        edges.map((node) => [tree.nodes[node.parent]?.id ?? null, node.id]),
      );
      const inBox = ([x, y]: Cell) => scene.boxes.some((box) => overlap(box, { x, y, w: 1, h: 1 }));
      for (const edge of scene.edges) {
        const from = byId.get(edge.from ?? "") as SceneBox;
        const to = byId.get(edge.to ?? "") as SceneBox;
        const [first, last] = [edge.cells[0] as Cell, edge.cells.at(-1) as Cell];
        // Out of one side of the parent on its middle row, into the facing side of the child.
        const right = to.x > from.x;
        expect(first).toEqual([right ? from.x + from.w : from.x - 1, midRow(from)]);
        expect(last).toEqual([right ? to.x - 1 : to.x + to.w, midRow(to)]);
        edge.cells.forEach((cell, k) => {
          expect(inBox(cell)).toBe(false);
          const before = edge.cells[k - 1];
          if (before !== undefined) {
            expect(Math.abs(cell[0] - before[0]) + Math.abs(cell[1] - before[1])).toBe(1);
          }
        });
      }
    }
  });

  test("the sides balance: in source order, a branch goes right when it fits in half the height", () => {
    const branch = (name: string, leaves: number) => [
      `    ${name}`,
      ...Array.from({ length: leaves }, (_, i) => `      ${name}${i}`),
    ];
    const sides = (...branches: string[][]) =>
      mindmapSides(treeOf(mindmap("  root", ...branches.flat())));
    const small = (name: string) => branch(name, 0);
    expect(sides(small("a"), small("b"), small("c"), small("d"))).toEqual([1, 1, -1, -1]);
    expect(sides(branch("big", 5), small("a"), small("b"), small("c"), small("d"))).toEqual([
      1, -1, -1, -1, -1,
    ]);
    expect(sides(small("a"), small("b"), small("c"), small("d"), branch("big", 5))).toEqual([
      1, 1, 1, 1, -1,
    ]);
    // One that fits neither half goes to the lower side, the right on a tie.
    expect(sides(branch("big", 9), small("a"))).toEqual([1, -1]);
    expect(sides(small("a"), branch("big", 9))).toEqual([1, -1]);
    expect(sides(small("a"))).toEqual([1]);
  });
});

describe("drawing a mind map's shapes", () => {
  const SHAPES = mindmap(
    "  root((Shapes))",
    "    sq[Square]",
    "    ro(Rounded)",
    "    ci((Circle))",
    "    ba))Bang((",
    "      child",
    "    cl)Cloud(",
    "      child",
    "    hx{{Hexagon}}",
    "    Plain",
  );

  function pictureOf(focus: string | null) {
    const scene = sceneOf(SHAPES);
    const b = sceneBounds(scene);
    const picture = diagramPicture({
      scene,
      highlight: highlightOf(scene, focus === null ? null : { box: focus }),
      width: b.w,
      height: b.h,
      left: b.x,
      top: b.y,
    });
    const at = (x: number, y: number) => (y - b.y) * picture.width + (x - b.x);
    return { scene, picture, at };
  }

  test("a bang is double, a cloud dashed with round corners, each joined by its own junctions", () => {
    expect(drawn(sceneOf(SHAPES))).toBe(
      [
        "  ╭───────╮     ╔══════╗                    ┌────────┐",
        "  │ child ├─────╢ Bang ╟──╮              ╭──┤ Square │",
        "  ╰───────╯     ╚══════╝  │              │  └────────┘",
        "                          │              │  ╭─────────╮",
        " ╭───────╮     ╭┄┄┄┄┄┄┄╮  │  ╭────────╮  ├──┤ Rounded │",
        " │ child ├─────┤ Cloud ├──┼──( Shapes )──┤  ╰─────────╯",
        " ╰───────╯     ╰┄┄┄┄┄┄┄╯  │  ╰────────╯  │  ╭────────╮",
        "                          │              ├──( Circle )",
        "             ╱─────────╲  │              │  ╰────────╯",
        "             < Hexagon >──╯              │  ╭───────╮",
        "             ╲─────────╱                 ╰──┤ Plain │",
        "                                            ╰───────╯",
      ].join("\n"),
    );
  });

  test("a bang's border is in warning, its text and lines in its branch's tone", () => {
    const { scene, picture, at } = pictureOf(null);
    const bang = boxNamed(scene, "Bang");
    expect(bang.tone).toBe("node");
    expect(picture.fg[at(bang.x, bang.y)]).toBe("warning");
    const cloud = boxNamed(scene, "Cloud");
    expect(cloud.tone).toBe("terminal");
    expect(picture.fg[at(cloud.x, cloud.y)]).toBe("success");
    expect(picture.fg[at(bang.x + 2, midRow(bang))]).toBe("text");
    const into = scene.edges.find((edge) => edge.to === bang.id);
    expect(into?.tone).toBe("node");
    const port = into?.cells.at(-1) ?? [0, 0];
    expect(picture.fg[at(port[0], port[1])]).toBe("accent");
  });

  test("focused, a bang stays double in the focus colour on the selection, a cloud turns heavy", () => {
    const { scene, picture, at } = pictureOf(boxNamed(sceneOf(SHAPES), "Bang").id);
    const bang = boxNamed(scene, "Bang");
    expect(
      pictureText(picture)
        .split("\n")
        .slice(0, 3)
        .map((line) => line.trimEnd()),
    ).toEqual([
      "  ╭───────╮     ╔══════╗                    ┌────────┐",
      "  │ child ├━━━━━╢ Bang ╟━━┓              ╭──┤ Square │",
      "  ╰───────╯     ╚══════╝  ┃              │  └────────┘",
    ]);
    expect(picture.fg[at(bang.x, bang.y)]).toBe("focus");
    expect(picture.bg[at(bang.x + 1, bang.y + 1)]).toBe("selection");
    const cloud = boxNamed(scene, "Cloud");
    const focusedCloud = pictureOf(cloud.id);
    const text = pictureText(focusedCloud.picture);
    expect(text).toContain("┏┅┅┅┅┅┅┅┓");
    expect(text).toContain("┫ Cloud ┣");
  });
});
