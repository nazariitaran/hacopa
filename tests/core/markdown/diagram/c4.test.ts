import { describe, expect, test } from "bun:test";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import type { Scene } from "../../../../src/core/markdown/diagram/scene.ts";
import type { Detail } from "../../../../src/core/markdown/diagram/source.ts";

const SOURCE = `C4Container
  title Shop
  Person(u, "User", "Someone who buys")
  Person_Ext(p, "Partner")
  System_Boundary(b, "Shop") {
    Container(api, "API", "Bun", "Does things, carefully")
    ContainerDb(db, "Store", "SQLite")
    ContainerQueue_Ext(q, "Queue", "Redis", "Jobs", $tags="v1")
    Container_Boundary(inner, "Core") {
      Component(c, "Core", "TypeScript")
    }
  }
  Enterprise_Boundary(e, "Acme") {
    System_Ext(mail, "Mail", "Sends email")
  }
  Rel(u, api, "Uses", "HTTPS")
  BiRel(api, db, "Reads and writes")
  Rel_Back(api, q, "Enqueues")
  RelIndex(1, api, mail, "Sends", "SMTP")
  Rel(c, db, "Reads")
  UpdateElementStyle(u, $fontColor="red")
  UpdateRelStyle(u, api, $textColor="blue")
  UpdateLayoutConfig($c4ShapeInRow="3")`;

function scene(source: string, detail: Detail = "full"): Scene {
  const diagram = diagramOf(source, detail);
  expect(diagram.problems).toEqual([]);
  if (diagram.scene === null) throw new Error("no scene");
  return diagram.scene;
}

describe("C4", () => {
  test("elements with their kinds, technologies and descriptions", () => {
    const s = scene(SOURCE);
    const box = (id: string) => s.boxes.find((b) => b.id === id);
    expect(box("api")?.lines).toEqual([
      { text: "API" },
      { text: "[Container: Bun]", style: "meta" },
      { text: "Does things, carefully", style: "body" },
    ]);
    expect([box("u")?.shape, box("u")?.tone]).toEqual(["person", "person"]);
    expect([box("p")?.shape, box("p")?.tone, box("p")?.lines[1]?.text]).toEqual([
      "person",
      "external",
      "[External person]",
    ]);
    expect([box("db")?.shape, box("db")?.tone]).toEqual(["cylinder", "store"]);
    expect([box("q")?.tone, box("q")?.lines.map((l) => l.text)]).toEqual([
      "external",
      ["Queue", "[External queue: Redis]", "Jobs"],
    ]);
    expect(box("api")?.detail).toBe("API [Container: Bun] — Does things, carefully");
    expect(diagramOf(SOURCE).title).toBe("Shop");
  });

  test("boundaries are frames, nested inside each other, holding their elements", () => {
    const s = scene(SOURCE);
    const frames = s.boxes.filter((b) => b.shape === "frame").map((b) => [b.id, b.lines[0]?.text]);
    expect(frames).toEqual([
      ["group:b", "Shop [System]"],
      ["group:e", "Acme [Enterprise]"],
      ["group:inner", "Core [Container]"],
    ]);
    const inner = s.boxes.find((b) => b.id === "group:inner");
    const outer = s.boxes.find((b) => b.id === "group:b");
    if (inner === undefined || outer === undefined) throw new Error("missing");
    expect(inner.x > outer.x && inner.x + inner.w < outer.x + outer.w).toBe(true);
  });

  test("relationships, with technologies at full detail only; RelIndex drops its index", () => {
    const pairs = (s: Scene) => s.edges.map((e) => `${e.from}>${e.to}:${e.label?.text ?? ""}`);
    expect(pairs(scene(SOURCE))).toEqual([
      "u>api:Uses [HTTPS]",
      "api>db:Reads and writes",
      "api>q:Enqueues",
      "api>mail:Sends [SMTP]",
      "c>db:Reads",
    ]);
    expect(pairs(scene(SOURCE, "compact"))).toEqual([
      "u>api:Uses",
      "api>db:Reads and writes",
      "api>q:Enqueues",
      "api>mail:Sends",
      "c>db:Reads",
    ]);
    expect(scene(SOURCE).edges.every((e) => e.dashed)).toBe(true);
    expect(diagramOf(SOURCE).notes).toEqual([]);
    expect(scene(SOURCE).edges.map((e) => e.detail)).toEqual([
      "User → API: Uses [HTTPS]",
      "API → Store: Reads and writes",
      "API → Queue: Enqueues",
      "API → Mail: Sends [SMTP]",
      "Core → Store: Reads",
    ]);
  });

  test("compact leaves out descriptions", () => {
    const api = scene(SOURCE, "compact").boxes.find((b) => b.id === "api");
    expect(api?.lines).toEqual([{ text: "API" }, { text: "[Container: Bun]", style: "meta" }]);
  });

  test("names draws each element by its name alone and no relationship label, closer together", () => {
    const names = scene(SOURCE, "names");
    const compact = scene(SOURCE, "compact");
    expect(names.boxes.find((b) => b.id === "api")?.lines).toEqual([{ text: "API" }]);
    expect(names.edges.map((edge) => edge.label)).toEqual(names.edges.map(() => undefined));
    expect(names.edges.find((edge) => edge.from === "u")?.detail).toBe("User → API: Uses [HTTPS]");
    expect(names.width).toBeLessThan(compact.width);
    expect(names.height).toBeLessThan(compact.height);
  });

  test("unknown elements, relationships to no element and stray lines are problems on their lines", () => {
    const d = diagramOf(`---
title: Broken
---
C4Context
  Person(u, "User")
  Widget(w, "Widget")
  Rel(u, nobody, "Calls")
  Rel(u, "a, \x1b]0;x\x07", "Calls")
  this is not C4
  }
  System_Boundary(b, "Open") {
  Rel(u)
  Rel(u, u, "Thinks")`);
    expect(d.problems).toEqual([
      { line: 6, rule: "syntax", message: '"Widget" is no C4 element hacopa reads' },
      { line: 7, rule: "syntax", message: 'the relationship names "nobody", which is no element' },
      { line: 8, rule: "syntax", message: "the relationship names, which is no element" },
      { line: 9, rule: "syntax", message: "this line is not C4 syntax hacopa reads" },
      { line: 10, rule: "syntax", message: "`}` closes no boundary" },
      { line: 11, rule: "syntax", message: "a boundary is never closed with `}`" },
      { line: 12, rule: "syntax", message: "a relationship names the elements it joins first" },
    ]);
    expect(d.notes).toEqual(["a relationship from User to itself is not drawn"]);
    expect(d.title).toBe("Broken");
  });

  test("a boundary alias used again is a problem, and what it holds stays in the boundary around it", () => {
    const d = diagramOf(`C4Context
  Boundary(b, "B1") {
    Boundary(b, "B2") {
      System(x, "X")
    }
  }
  Boundary(b, "B3") {
    System(y, "Y")
  }`);
    expect(d.problems).toEqual([
      { line: 3, rule: "syntax", message: 'the alias "b" is already a boundary\'s' },
      { line: 7, rule: "syntax", message: 'the alias "b" is already a boundary\'s' },
    ]);
    const s = d.scene;
    if (s === null) throw new Error("no scene");
    expect(s.boxes.map((b) => b.id)).toEqual(["group:b", "x", "y"]);
    const frame = s.boxes[0];
    const x = s.boxes[1];
    if (frame === undefined || x === undefined) throw new Error("missing");
    expect(
      x.x > frame.x &&
        x.x + x.w < frame.x + frame.w &&
        x.y > frame.y &&
        x.y + x.h < frame.y + frame.h,
    ).toBe(true);
  });

  test("every C4 header is drawn", () => {
    for (const header of ["C4Context", "C4Container", "C4Component", "C4Dynamic", "C4Deployment"]) {
      expect(diagramOf(`${header}\n  System(a, "A")`).kind).toBe("c4");
    }
    expect(
      diagramOf(
        'C4Deployment\n  Deployment_Node(n, "Server", "Ubuntu") {\n    Container(a, "A")\n  }',
      ).problems,
    ).toEqual([]);
  });
});
