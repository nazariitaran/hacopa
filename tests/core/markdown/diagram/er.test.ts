import { describe, expect, test } from "bun:test";
import { checkDiagram } from "../../../../src/core/markdown/diagram/check.ts";
import { diagramOf } from "../../../../src/core/markdown/diagram/diagram.ts";
import type { Scene, SceneBox } from "../../../../src/core/markdown/diagram/scene.ts";
import type { Detail } from "../../../../src/core/markdown/diagram/source.ts";

function scene(source: string, detail: Detail = "full"): Scene {
  const diagram = diagramOf(source, detail);
  expect(diagram.problems).toEqual([]);
  expect(diagram.notes).toEqual([]);
  if (diagram.scene === null) throw new Error("no scene");
  return diagram.scene;
}

const er = (...lines: string[]) => ["erDiagram", ...lines.map((line) => `  ${line}`)].join("\n");
const box = (s: Scene, id: string): SceneBox | undefined => s.boxes.find((b) => b.id === id);
const details = (s: Scene) => s.edges.map((edge) => edge.detail);
const problems = (source: string) =>
  checkDiagram(source).problems.map((p) => `${p.line} ${p.rule}: ${p.message}`);

describe("entities", () => {
  test("bare, quoted, in any script, with `-` and `_`, aliased, or first named in a relationship", () => {
    const s = scene(
      er(
        "CUSTOMER",
        '"Customer Account"',
        "NAMED-DRIVER",
        "order_line",
        "Kunde",
        "顧客",
        "p[Person]",
        'q["Quoted person"]',
        "A ||--o{ B : has",
      ),
    );
    expect(s.boxes.map((b) => [b.id, b.lines[0]?.text])).toEqual([
      ["CUSTOMER", "CUSTOMER"],
      ["Customer Account", "Customer Account"],
      ["NAMED-DRIVER", "NAMED-DRIVER"],
      ["order_line", "order_line"],
      ["Kunde", "Kunde"],
      ["顧客", "顧客"],
      ["p", "Person"],
      ["q", "Quoted person"],
      ["A", "A"],
      ["B", "B"],
    ]);
    expect(s.boxes.every((b) => b.shape === "rect" && b.tone === "node" && b.selectable)).toBe(
      true,
    );
    expect(box(s, "CUSTOMER")?.table).toBeUndefined();
  });

  test("an aliased entity is joined by its id, and its label names it", () => {
    const s = scene(er("p[Person] {", "  string name", "}", "p ||--o{ CAR : drives"));
    expect(box(s, "p")?.lines).toEqual([{ text: "Person" }]);
    expect(details(s)).toEqual(["Person drives CAR: exactly one to zero or more"]);
  });

  test("a focused entity says its name and attribute count", () => {
    const s = scene(er("ONE {", "  int id", "}", "TWO {", "  int id", "  int b", "}", "NONE"));
    expect(s.boxes.map((b) => b.detail)).toEqual([
      "ONE: 1 attribute",
      "TWO: 2 attributes",
      "NONE: 0 attributes",
    ]);
  });

  test("two blocks for one entity join their attributes, and an empty block is no table", () => {
    const s = scene(er("A {", "  int x", "}", "A {", "  int y", "}", "B {}", "C { }"));
    expect(box(s, "A")?.table?.rows.map((row) => row[1])).toEqual(["x", "y"]);
    expect(box(s, "B")?.table).toBeUndefined();
    expect(box(s, "C")?.table).toBeUndefined();
  });
});

describe("attributes", () => {
  const SOURCE = er(
    "CUSTOMER {",
    "  string name",
    '  string email UK "login name"',
    "  varchar(255) address",
    "  string[] tags",
    "  string? middle_name",
    "  int *id PK, FK",
    '  int other PK,FK,UK "c"',
    "}",
  );

  test("in columns: type, name, keys and comment, the keys and comment muted", () => {
    const table = box(scene(SOURCE), "CUSTOMER")?.table;
    expect(table?.rows).toEqual([
      ["string", "name", "", ""],
      ["string", "email", "UK", "login name"],
      ["varchar(255)", "address", "", ""],
      ["string[]", "tags", "", ""],
      ["string?", "middle_name", "", ""],
      ["int", "*id", "PK, FK", ""],
      ["int", "other", "PK, FK, UK", "c"],
    ]);
    expect(table?.columns).toEqual([
      { width: 12, style: "body" },
      { width: 11, style: "body" },
      { width: 10, style: "meta" },
      { width: 10, style: "meta" },
    ]);
  });

  test("compact detail leaves out types and comments, keeping names and keys", () => {
    const table = box(scene(SOURCE, "compact"), "CUSTOMER")?.table;
    expect(table?.rows[1]).toEqual(["", "email", "UK", ""]);
    expect(table?.columns.map((column) => column.width)).toEqual([0, 11, 10, 0]);
  });

  test("keys keeps the attributes with keys, by name and keys; an entity with none is a plain box", () => {
    const keys = scene(
      er("CUSTOMER {", "  string name", "  int id PK", "}", "NOTE {", "  string text", "}"),
      "keys",
    );
    const table = box(keys, "CUSTOMER")?.table;
    expect(table?.rows).toEqual([["", "id", "PK", ""]]);
    expect(table?.columns.map((column) => column.width)).toEqual([0, 2, 2, 0]);
    expect(box(keys, "NOTE")?.table).toBeUndefined();
    expect(box(keys, "NOTE")?.detail).toBe("NOTE: 1 attribute");
  });

  test("names draws entities by name alone and no relationship label, closer together", () => {
    const source = er(
      "CUSTOMER {",
      "  int id PK",
      "}",
      "ORDER {",
      "  int id PK",
      "  int customer FK",
      "}",
      "CUSTOMER ||--o{ ORDER : places",
    );
    const keys = scene(source, "keys");
    const names = scene(source, "names");
    expect(names.boxes.map((b) => b.table)).toEqual([undefined, undefined]);
    expect(names.edges[0]?.label).toBeUndefined();
    expect(names.edges[0]?.marks?.length).toBe(keys.edges[0]?.marks?.length);
    expect(details(names)).toEqual(["CUSTOMER places ORDER: exactly one to zero or more"]);
    expect(names.width).toBeLessThan(keys.width);
    expect(names.height).toBeLessThan(keys.height);
  });

  test("a long type, name or comment is cut to its column's room", () => {
    const table = box(
      scene(er("A {", `  ${"t".repeat(40)} ${"n".repeat(40)} "${"c".repeat(40)}"`, "}")),
      "A",
    )?.table;
    expect(table?.rows[0]?.map((cell) => cell.length)).toEqual([24, 32, 0, 32]);
    expect(table?.rows[0]?.[0]?.endsWith("…")).toBe(true);
  });
});

describe("relationships", () => {
  test("every end in symbols, either way round, identifying or not, with a word or quoted label", () => {
    const s = scene(
      er(
        "A |o--o| B : one",
        "C ||..|| D : two",
        'E }o--o{ F : "three words here"',
        'G }|..|{ H : ""',
        "I o{--|| J : mirrored",
        "K ||--}o L : mirrored",
        "M|o--|{N:tight",
      ),
    );
    expect(details(s)).toEqual([
      "A one B: zero or one to zero or one",
      "C two D: exactly one to exactly one",
      "E three words here F: zero or more to zero or more",
      "G and H: one or more to one or more",
      "I mirrored J: zero or more to exactly one",
      "K mirrored L: exactly one to zero or more",
      "M tight N: zero or one to one or more",
    ]);
    expect(s.edges.map((edge) => edge.dashed)).toEqual([
      false,
      true,
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(s.edges.map((edge) => edge.label?.text)).toEqual([
      "one",
      "two",
      "three words here",
      undefined,
      "mirrored",
      "mirrored",
      "tight",
    ]);
    expect(s.edges.every((edge) => !edge.arrowEnd)).toBe(true);
  });

  test("every end in words, joined by `to` or `optionally to`", () => {
    const s = scene(
      er(
        "CAR 1 to zero or more NAMED-DRIVER : allows",
        "A only one optionally to one or many B : x",
        "C one or zero to many(0) D : x",
        "E zero or one to 1+ F : x",
        "G zero or many optionally to 0+ H : x",
        "I many(1) to only one J : x",
        "K one or more to zero or one L : x",
      ),
    );
    expect(details(s)).toEqual([
      "CAR allows NAMED-DRIVER: exactly one to zero or more",
      "A x B: exactly one to one or more",
      "C x D: zero or one to zero or more",
      "E x F: zero or one to one or more",
      "G x H: zero or more to zero or more",
      "I x J: one or more to exactly one",
      "K x L: one or more to zero or one",
    ]);
    expect(s.edges.map((edge) => edge.dashed)).toEqual([
      false,
      true,
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  test("a relationship of an entity to itself is read, not drawn, and says so", () => {
    const diagram = diagramOf(er("FOLDER |o..o{ FOLDER : contains", "FOLDER ||--o{ PAGE : holds"));
    expect(diagram.problems).toEqual([]);
    expect(diagram.notes).toEqual(["a relationship of FOLDER to itself is not drawn"]);
    expect(diagram.scene?.edges).toHaveLength(1);
  });
});

describe("skipped and shared lines", () => {
  test("style lines and class suffixes are skipped; comments, front matter and acc lines as every kind", () => {
    const source = [
      "---",
      "title: Shop",
      "---",
      "erDiagram",
      "  %% a comment",
      "  accTitle: Shop",
      "  accDescr { the shop's tables }",
      "  style CUSTOMER fill:#f9f",
      "  style A,B stroke:#000",
      "  classDef red fill:#f00",
      "  class CUSTOMER red",
      "  class A,B c1,c2",
      "  CUSTOMER:::red",
      "  CAR:::someclass {",
      "    string make",
      "  }",
      "  A:::a,b ||--o{ B:::c : has",
      "  PERSON o{--|| HOUSE:::bar : has",
      "  direction TB",
    ].join("\n");
    const diagram = diagramOf(source);
    expect(diagram.problems).toEqual([]);
    expect(diagram.notes).toEqual([]);
    expect(diagram.title).toBe("Shop");
    expect(diagram.scene?.boxes.map((b) => b.id)).toEqual([
      "CUSTOMER",
      "CAR",
      "A",
      "B",
      "PERSON",
      "HOUSE",
    ]);
  });

  test("a direction other than top to bottom is drawn top to bottom, with a note", () => {
    expect(diagramOf(er("direction LR", "A ||--o{ B : has")).notes).toEqual([
      "drawn top to bottom",
    ]);
  });
});

describe("problems, each at its line, front matter counted", () => {
  test("lines hacopa does not read", () => {
    const source = [
      "---",
      "title: Shop",
      "---",
      "erDiagram",
      "  CUSTOMER ||--o{ ORDER",
      "  CUSTOMER ||--o{ ORDER : places orders",
      "  CUSTOMER ||--o{ ORDER : 1st",
      "  CUSTOMER || -- o{ ORDER : places",
      "  CUSTOMER || to o{ ORDER : places",
      "  CUSTOMER one to many ORDER : places",
      "  CUSTOMER ||--u{ ORDER : places",
      "  p[Person] ||--o{ ORDER : places",
      "  CUSTOMER ||--o{ o[Order] : places",
      "  1CUSTOMER",
      "  CUSTOMER { string name }",
      "  title Shop",
      "  direction sideways",
      "  }",
      "  ORDER {",
      "    decimal(10,2) price",
      "    List<string> names",
      "    string name PK FK",
      "    string",
      "  }",
    ].join("\n");
    const relation = "syntax: this line is not ER diagram syntax hacopa reads";
    const attribute = "syntax: this line is not an attribute hacopa reads";
    expect(problems(source)).toEqual([
      `5 ${relation}`,
      `6 ${relation}`,
      `7 ${relation}`,
      `8 ${relation}`,
      `9 ${relation}`,
      `10 ${relation}`,
      `11 ${relation}`,
      `12 ${relation}`,
      `13 ${relation}`,
      `14 ${relation}`,
      `15 ${relation}`,
      "16 syntax: an ER diagram takes its title from front matter, not a `title` line",
      "17 syntax: a direction is TB, TD, BT, LR or RL",
      "18 syntax: `}` closes no entity",
      `20 ${attribute}`,
      `21 ${attribute}`,
      `22 ${attribute}`,
      `23 ${attribute}`,
    ]);
    expect(diagramOf(source).problems).toEqual(checkDiagram(source).problems);
  });

  test("an empty or blank alias", () => {
    const relation = "syntax: this line is not ER diagram syntax hacopa reads";
    expect(problems(er("p[]", 'q[""]', "r[   ]", 's["  "] {', "}"))).toEqual([
      `2 ${relation}`,
      `3 ${relation}`,
      `4 ${relation}`,
      `5 ${relation}`,
      "6 syntax: `}` closes no entity",
    ]);
  });

  test("a comment with no blank before it, and an attribute name with brackets", () => {
    const attribute = "syntax: this line is not an attribute hacopa reads";
    const source = er(
      "A {",
      '  string email"login"',
      '  string email PK"login"',
      '  string email PK, FK"login"',
      "  string na[me]",
      "  string na(me)",
      '  string email PK "login"',
      "}",
    );
    expect(problems(source)).toEqual([3, 4, 5, 6, 7].map((line) => `${line} ${attribute}`));
  });

  test("a block never closed", () => {
    expect(problems(er("A ||--o{ B : has", "ORDER {", "  int id"))).toEqual([
      '3 syntax: the entity "ORDER" is never closed with `}`',
    ]);
  });
});
