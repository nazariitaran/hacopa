import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../src/core/icons.ts";
import { cellGeometry, type Density } from "../../../src/core/plan/geometry.ts";
import { LANE_KINDS, type LaneKind, type PlanTicket } from "../../../src/core/plan/lanes.ts";
import { layoutPlan, type PlanGraph } from "../../../src/core/plan/layout.ts";
import {
  CELL_BOLD,
  type CellPicture,
  type PictureOptions,
  pictureCell,
  pictureText,
  planPicture,
} from "../../../src/core/plan/picture.ts";
import { routeEdges } from "../../../src/core/plan/routing.ts";
import { type PlanTrace, traceOf } from "../../../src/core/plan/trace.ts";
import type { ColourToken } from "../../../src/core/themes/tokens.ts";
import { PLAN_BIG, planTicket } from "../../fixtures/plans.ts";

interface Paint {
  readonly density: Density;
  readonly trace?: PlanTrace | null;
  readonly selected?: number | null;
  readonly width?: number;
  readonly height?: number;
  readonly left?: number;
  readonly top?: number;
  readonly icons?: PictureOptions["icons"];
}

/** The whole plan, or the view given, as cells. */
function paint(graph: PlanGraph, options: Paint): CellPicture {
  const geometry = cellGeometry(graph, options.density);
  const trace = options.trace ?? null;
  return planPicture({
    graph,
    geometry,
    routes: routeEdges(graph, geometry),
    trace,
    selected: options.selected ?? null,
    icons: options.icons ?? ICONS.unicode,
    width: options.width ?? geometry.width,
    height: options.height ?? geometry.height,
    left: options.left ?? 0,
    top: options.top ?? 0,
  });
}

/** Every cell whose character is drawn in `fg`, as `x,y char`. */
function cellsIn(picture: CellPicture, fg: ColourToken): string[] {
  const found: string[] = [];
  for (let y = 0; y < picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const cell = pictureCell(picture, x, y);
      if (cell.fg === fg && cell.char.trim() !== "") found.push(`${x},${y} ${cell.char}`);
    }
  }
  return found;
}

/** The cell where `text` starts on the picture's rows. */
function find(picture: CellPicture, text: string): { x: number; y: number } {
  const rows = pictureText(picture).split("\n");
  for (const [y, row] of rows.entries()) {
    const x = [...row].join("").indexOf(text);
    if (x >= 0) return { x: [...row.slice(0, x)].length, y };
  }
  throw new Error(`"${text}" is not in the picture`);
}

describe("painting", () => {
  const graph = layoutPlan({ tickets: PLAN_BIG, outside: new Map(), lanes: LANE_KINDS.assignee });
  const idOf = (title: string) => PLAN_BIG.find((ticket) => ticket.title === title)?.id ?? 0;

  test("normal shows titles and readiness; compact one line per card; mini only labels", () => {
    const normal = pictureText(paint(graph, { density: "normal" }));
    expect(normal).toContain("Auth service");
    expect(normal).toContain("● #11 · @ana · done");
    expect(normal).not.toContain("step 1");
    expect(normal).toContain("▶");

    const compact = pictureText(paint(graph, { density: "compact" }));
    expect(compact).toContain("● #11 Auth service");

    const mini = pictureText(paint(graph, { density: "mini" }));
    expect(mini).toContain("#11");
    expect(mini).not.toContain("Auth service");
  });

  test("traced edges are drawn heavy, in the trace colours", () => {
    const trace = traceOf(graph, idOf("Onboarding screens"));
    const picture = paint(graph, { density: "normal", trace });
    const heavy: ColourToken[] = [];
    for (let i = 0; i < picture.chars.length; i++) {
      if (/[━┃┏┓┗┛┣┫┳┻╋]/.test(picture.chars[i] ?? "")) heavy.push(picture.fg[i] ?? "text");
    }
    expect(heavy.length).toBeGreaterThan(0);
    expect(new Set(heavy)).toEqual(new Set<ColourToken>(["planNeeds", "planUnblocks"]));
  });
});

// 1 ← 2, 1 ← 3 and the outside 9 ← 3, then 4 waits for 2 and 3.
const SMALL: readonly PlanTicket[] = [
  planTicket(1, { title: "Design the API", assignee: "ana", category: "complete" }),
  planTicket(2, { title: "Build the API", assignee: "ana", category: "started", dependsOn: [1] }),
  planTicket(3, { title: "Build the UI", assignee: "bo", dependsOn: [1, 9] }),
  planTicket(4, { title: "Ship it", category: "backlog", dependsOn: [2, 3] }),
  planTicket(9, { title: "Vendor SDK", assignee: "cy" }),
];

function small(lanes: LaneKind): PlanGraph {
  return layoutPlan({ tickets: SMALL, outside: new Map([[9, false]]), lanes });
}

describe("frames", () => {
  test("normal, lanes off", () => {
    expect(
      pictureText(paint(small(LANE_KINDS.none), { density: "normal" })),
    ).toMatchInlineSnapshot(`
      "                                                                                                 
      ▌ Design the API            ─┬───▶▌ Build the API             ─┬───▶▌ Ship it                    
      ▌ ● #1 · @ana · done         │    ▌ ◐ #2 · @ana · in-progress  │    ▌ ⊘ #4 · blocked             
                                   │                                 │                                 
      ╎ Vendor SDK                ─┴───▶▌ Build the UI              ─╯                                 
      ╎ ⊘ #9 · @cy · outside            ▌ ⊘ #3 · @bo · blocked                                         
                                                                                                       "
    `);
  });

  test("normal, lanes by assignee", () => {
    expect(
      pictureText(paint(small(LANE_KINDS.assignee), { density: "normal" })),
    ).toMatchInlineSnapshot(`
      "                                                                                                              
       ana         ▌ Design the API            ─┬───▶▌ Build the API             ─╮                                 
                   ▌ ● #1 · @ana · done         │    ▌ ◐ #2 · @ana · in-progress  │                                 
                                                │                                 │                                 
                                                │                                 │                                 
       bo                                       ╰┬──▶▌ Build the UI              ─┼╮                                
                                                 │   ▌ ⊘ #3 · @bo · blocked       ││                                
                                                 │                                ││                                
                                                 │                                ││                                
       cy          ╎ Vendor SDK                ──╯                                ││                                
                   ╎ ⊘ #9 · @cy · outside                                         ││                                
                                                                                  ││                                
                                                                                  ││                                
       no assignee                                                                ╰┴──▶▌ Ship it                    
                                                                                       ▌ ⊘ #4 · blocked             
                                                                                                                    "
    `);
  });

  test("compact, lanes off", () => {
    expect(
      pictureText(paint(small(LANE_KINDS.none), { density: "compact" })),
    ).toMatchInlineSnapshot(`
      "                                                                                   
      ▌ ● #1 Design the API   ─┬──▶▌ ◐ #2 Build the API    ─┬──▶▌ ⊘ #4 Ship it           
                               │                            │                            
      ╎ ⊘ #9 Vendor SDK       ─┴──▶▌ ⊘ #3 Build the UI     ─╯                            
                                                                                         "
    `);
  });

  test("compact, lanes by assignee", () => {
    expect(
      pictureText(paint(small(LANE_KINDS.assignee), { density: "compact" })),
    ).toMatchInlineSnapshot(`
      "                                                                                                
       ana         ▌ ● #1 Design the API   ─┬──▶▌ ◐ #2 Build the API    ─╮                            
                                            │                            │                            
                                            │                            │                            
       bo                                   ╰┬─▶▌ ⊘ #3 Build the UI     ─┼╮                           
                                             │                           ││                           
                                             │                           ││                           
       cy          ╎ ⊘ #9 Vendor SDK       ──╯                           ││                           
                                                                         ││                           
                                                                         ││                           
       no assignee                                                       ╰┴─▶▌ ⊘ #4 Ship it           
                                                                                                      "
    `);
  });

  test("mini, lanes off", () => {
    expect(pictureText(paint(small(LANE_KINDS.none), { density: "mini" }))).toMatchInlineSnapshot(`
      "                     
      ▌#1 ─┬─▶▌#2 ─┬─▶▌#4  
           │       │       
      ╎#9 ─┴─▶▌#3 ─╯       
                           "
    `);
  });

  test("mini, lanes by assignee", () => {
    expect(
      pictureText(paint(small(LANE_KINDS.assignee), { density: "mini" })),
    ).toMatchInlineSnapshot(`
      "                                    
       ana         ▌#1 ─┬──▶▌#2 ─╮        
                        │        │        
                        │        │        
       bo               ╰┬─▶▌#3 ─┼╮       
                         │       ││       
                         │       ││       
       cy          ╎#9 ──╯       ││       
                                 ││       
                                 ││       
       no assignee               ╰┴─▶▌#4  
                                          "
    `);
  });

  test("a trace from 3 at each density draws its edges heavy and the others light", () => {
    const graph = small(LANE_KINDS.none);
    const trace = traceOf(graph, 3);
    const frames = (["normal", "compact", "mini"] as const).map((density) =>
      pictureText(paint(graph, { density, trace, selected: 3 })),
    );
    expect(frames.join("\n\n")).toMatchInlineSnapshot(`
      "                                                                                                 
      ▌ Design the API            ━┓───▶▌ Build the API             ─┏━━━▶▌ Ship it                    
      ▌ ● #1 · @ana · done         ┃    ▌ ◐ #2 · @ana · in-progress  ┃    ▌ ⊘ #4 · blocked             
                                   ┃    ▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁ ┃                                 
      ╎ Vendor SDK                ━┻━━━▶▌ Build the UI             ▐━┛                                 
      ╎ ⊘ #9 · @cy · outside            ▌ ⊘ #3 · @bo · blocked     ▐                                   
                                        ▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔                                   

                                                                                         
      ▌ ● #1 Design the API   ━┓──▶▌ ◐ #2 Build the API    ─┏━━▶▌ ⊘ #4 Ship it           
                               ┃   ▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁ ┃                            
      ╎ ⊘ #9 Vendor SDK       ━┻━━▶▌ ⊘ #3 Build the UI    ▐━┛                            
                                   ▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔▔                              

                           
      ▌#1 ━┓─▶▌#2 ─┏━▶▌#4  
           ┃  ▁▁▁▁ ┃       
      ╎#9 ━┻━▶▌#3▐━┛       
              ▔▔▔▔         "
    `);
  });

  test("a plan wider than the view is cut at its edges, with cues where it continues and lane names kept", () => {
    const graph = small(LANE_KINDS.assignee);
    const frames = (["normal", "compact", "mini"] as const).map((density) => {
      const whole = cellGeometry(graph, density);
      const width = Math.floor(whole.width / 2);
      expect(whole.width).toBeGreaterThan(width);
      const left = Math.floor(whole.width / 3);
      return pictureText(paint(graph, { density, width, height: whole.height - 2, left, top: 2 }));
    });
    expect(frames.join("\n\n")).toMatchInlineSnapshot(`
      " ana         « #2 · @ana · in-progress  │             »
                                              │              
                                              │              
       bo          «uild the UI              ─┼╮            »
                     #3 · @bo · blocked       ││             
                                              ││             
                                              ││             
       cy          «                          ││            »
                                              ││             
                                              ││             
                                              ││             
       no assignee «                          ╰┴──▶▌ Ship it»
                                                   ▌ ⊘ #4 ·  
                                                             

       ana         «                     │           »
                                         │            
       bo          «#3 Build the UI     ─┼╮          »
                                         ││           
                                         ││           
       cy          «                     ││          »
                                         ││           
                                         ││           
       no assignee «                     ╰┴─▶▌ ⊘ #4 S»
                                                      

       ana         « │ »
                     │  
       bo          «─┼╮»
                     ││ 
                     ││ 
       cy          « ││»
                     ││ 
                     ││ 
       no assignee « ╰┴»
                        "
    `);
  });

  test("sideways overflow cues appear only on the sides where the graph continues, using the icon set", () => {
    const graph = small(LANE_KINDS.none);
    const whole = cellGeometry(graph, "normal");
    const width = 40;
    const maxLeft = whole.width - width;

    const full = paint(graph, { density: "normal" });
    expect(pictureText(full)).not.toContain("«");
    expect(pictureText(full)).not.toContain("»");

    const atLeft = paint(graph, { density: "normal", width, left: 0 });
    expect(pictureText(atLeft)).not.toContain("«");
    expect(pictureText(atLeft)).toContain("»");
    const rightCue = find(atLeft, "»");
    expect(rightCue.x).toBe(width - 1);
    expect(pictureCell(atLeft, rightCue.x, rightCue.y)).toMatchObject({
      char: "»",
      fg: "accent",
      attributes: CELL_BOLD,
    });

    const middle = paint(graph, { density: "normal", width, left: 10 });
    expect(find(middle, "«").x).toBe(0);
    expect(find(middle, "»").x).toBe(width - 1);

    const atRight = paint(graph, { density: "normal", width, left: maxLeft });
    expect(pictureText(atRight)).toContain("«");
    expect(pictureText(atRight)).not.toContain("»");

    const nerd = ICONS["nerd-font"];
    const nerdMid = paint(graph, { density: "normal", width, left: 10, icons: nerd });
    expect(pictureText(nerdMid)).toContain(nerd.moreLeft);
    expect(pictureText(nerdMid)).toContain(nerd.moreRight);

    // Narrow views: when only 1 column lies past lane labels, right cue wins; with 0, neither draws.
    const laned = small(LANE_KINDS.assignee);
    const labelW = cellGeometry(laned, "normal").labelW;
    const oneCol = pictureText(paint(laned, { density: "normal", width: labelW + 1, left: 5 }));
    expect(oneCol).toContain("»");
    expect(oneCol).not.toContain("«");
    const noRoom = pictureText(paint(laned, { density: "normal", width: labelW, left: 5 }));
    expect(noRoom).not.toContain("«");
    expect(noRoom).not.toContain("»");
  });
});

describe("cards", () => {
  const graph = small(LANE_KINDS.assignee);

  test("are coloured by their status category, with the readiness mark", () => {
    const picture = paint(graph, { density: "compact" });
    const at = (text: string) => find(picture, text);
    const expected: Array<[string, ColourToken, ColourToken]> = [
      ["#1 Design", "planCardComplete", "statusComplete"],
      ["#2 Build", "planCardStarted", "statusStarted"],
      ["#3 Build", "planCardUnstarted", "statusUnstarted"],
      ["#4 Ship", "planCardBacklog", "statusBacklog"],
    ];
    for (const [text, card, status] of expected) {
      const { x, y } = at(text);
      const title = pictureCell(picture, x, y);
      expect(title).toEqual({ char: "#", fg: "text", bg: card, attributes: CELL_BOLD });
      expect(pictureCell(picture, x - 2, y)).toMatchObject({ fg: status, bg: card });
      expect(pictureCell(picture, x - 4, y)).toMatchObject({ char: "▌", fg: status, bg: card });
    }
    expect(pictureCell(picture, at("#1 Design").x - 2, at("#1 Design").y).char).toBe("●");
    expect(pictureCell(picture, at("#2 Build").x - 2, at("#2 Build").y).char).toBe("◐");
    expect(pictureCell(picture, at("#3 Build").x - 2, at("#3 Build").y).char).toBe("⊘");
  });

  test("draw the readiness marks of the icon set given", () => {
    const nerd = ICONS["nerd-font"];
    const picture = paint(graph, { density: "compact", icons: nerd });
    const { x, y } = find(picture, "#1 Design");
    expect(pictureCell(picture, x - 2, y).char).toBe(nerd.statusComplete);
  });

  test("an outside card is faded, with a dashed bar, and its edges are faded", () => {
    const picture = paint(graph, { density: "normal" });
    const { x, y } = find(picture, "Vendor SDK");
    expect(pictureCell(picture, x, y)).toEqual({
      char: "V",
      fg: "planFaded",
      bg: "planCardOutside",
      attributes: 0,
    });
    expect(pictureCell(picture, x - 2, y)).toMatchObject({ char: "╎", fg: "planFaded" });
    expect(pictureText(picture)).toContain("#9 · @cy · outside");
    const lines = cellsIn(picture, "planFaded").filter((cell) => /[─│╭╮╰╯├┤┬┴┼]$/.test(cell));
    expect(lines.length).toBeGreaterThan(0);
  });

  test("in a trace, the selected card is on its own background, and cards off the trace are faded", () => {
    const trace = traceOf(graph, 2);
    const picture = paint(graph, { density: "compact", trace, selected: 2 });
    const card = (text: string) => {
      const { x, y } = find(picture, text);
      return { title: pictureCell(picture, x, y), bar: pictureCell(picture, x - 4, y) };
    };
    expect(card("#2 Build").title).toMatchObject({ fg: "text", bg: "planCardSelected" });
    expect(card("#2 Build").bar).toMatchObject({ fg: "focus", bg: "planCardSelected" });
    const selectedPos = find(picture, "#2 Build");
    expect(pictureCell(picture, selectedPos.x - 4, selectedPos.y - 1)).toMatchObject({
      char: "▁",
      fg: "focus",
    });
    expect(pictureCell(picture, selectedPos.x - 4, selectedPos.y + 1)).toMatchObject({
      char: "▔",
      fg: "focus",
    });
    expect(pictureCell(picture, selectedPos.x - 4 + 23, selectedPos.y)).toMatchObject({
      char: "▐",
      fg: "focus",
      bg: "planCardSelected",
    });
    expect(card("#1 Design").title).toMatchObject({ fg: "text", bg: "planCardComplete" });
    expect(card("#1 Design").bar).toMatchObject({ fg: "planNeeds" });
    expect(card("#4 Ship").bar).toMatchObject({ fg: "planUnblocks" });
    expect(card("#3 Build").title).toEqual({
      char: "#",
      fg: "planFaded",
      bg: "planCardFaded",
      attributes: 0,
    });
    expect(card("#3 Build").bar).toMatchObject({ fg: "planFaded" });
  });

  test("an outside card on the needs side of a trace keeps its faded look and takes the trace's bar", () => {
    const trace = traceOf(graph, 3);
    const picture = paint(graph, { density: "compact", trace, selected: 3 });
    const { x, y } = find(picture, "#9 Vendor");
    expect(pictureCell(picture, x, y)).toMatchObject({ fg: "planFaded", bg: "planCardOutside" });
    expect(pictureCell(picture, x - 4, y)).toMatchObject({ char: "╎", fg: "planNeeds" });
  });

  test("a selected card with no trace is on the selected background, and no card is faded", () => {
    const picture = paint(graph, { density: "compact", selected: 4 });
    expect(pictureCell(picture, find(picture, "#4 Ship").x, find(picture, "#4 Ship").y).bg).toBe(
      "planCardSelected",
    );
    expect(picture.bg).not.toContain("planCardFaded");
    const { x, y } = find(picture, "#2 Build");
    expect(pictureCell(picture, x, y).bg).toBe("planCardStarted");
  });

  test("a selected card keeps its complete top and bottom focus border even across step-skipping tracks", () => {
    // Ticket 1 -> 2 -> 3 and a step-skipping edge 1 -> 3 whose track passes along the gap row of 2.
    const skipped = layoutPlan({
      tickets: [
        planTicket(1, { title: "One" }),
        planTicket(2, { title: "Two", dependsOn: [1] }),
        planTicket(3, { title: "Three", dependsOn: [1, 2] }),
      ],
      outside: new Map(),
      lanes: LANE_KINDS.none,
    });
    const geometry = cellGeometry(skipped, "compact");
    const pos = geometry.positions.get(2);
    if (pos === undefined) throw new Error("missing card 2");
    const picture = paint(skipped, { density: "compact", trace: traceOf(skipped, 2), selected: 2 });
    for (let col = pos.x; col < pos.x + geometry.nodeW; col++) {
      expect(pictureCell(picture, col, pos.y - 1)).toMatchObject({ char: "▁", fg: "focus" });
      expect(pictureCell(picture, col, pos.y + geometry.nodeH)).toMatchObject({
        char: "▔",
        fg: "focus",
      });
    }
  });
});

describe("stored text", () => {
  test("a title holding an escape sequence paints no ESC byte", () => {
    const graph = layoutPlan({
      tickets: [
        planTicket(1, {
          title: "\u001b[31mred\u001b]0;owned\u0007 title\u009b2J",
          assignee: "\u001b[1mana",
        }),
      ],
      outside: new Map(),
      lanes: LANE_KINDS.assignee,
    });
    for (const density of ["normal", "compact", "mini"] as const) {
      const text = pictureText(paint(graph, { density }));
      const controls = [...text].filter((char) => {
        const code = char.charCodeAt(0);
        return char !== "\n" && (code < 0x20 || (code >= 0x7f && code <= 0x9f));
      });
      expect(controls).toEqual([]);
    }
    const normal = pictureText(paint(graph, { density: "normal" }));
    expect(normal).toContain("red title");
    expect(normal).toContain("@ana");
  });

  test("a title's line breaks and tabs are spaces", () => {
    const graph = layoutPlan({
      tickets: [planTicket(1, { title: "one\ntwo\tthree" })],
      outside: new Map(),
      lanes: LANE_KINDS.none,
    });
    expect(pictureText(paint(graph, { density: "compact" }))).toContain("#1 one two three");
  });

  test("a wide title is cut on a grapheme, and a wide grapheme cut by the view's edge is a blank", () => {
    const graph = layoutPlan({
      tickets: [planTicket(1, { title: "漢字のタイトルはとても長いです 👩‍💻" })],
      outside: new Map(),
      lanes: LANE_KINDS.none,
    });
    const picture = paint(graph, { density: "normal" });
    const { x, y } = find(picture, "漢");
    expect(pictureCell(picture, x, y).char).toBe("漢");
    expect(pictureCell(picture, x + 1, y).char).toBe("");
    const row = pictureText(picture).split("\n")[y] ?? "";
    expect(Bun.stringWidth(row)).toBe(picture.width);
    expect(row).toContain("…");

    for (let left = 0; left < 6; left++) {
      const view = paint(graph, { density: "normal", width: 12, height: 3, left });
      for (const line of pictureText(view).split("\n")) expect(Bun.stringWidth(line)).toBe(12);
    }
  });
});
