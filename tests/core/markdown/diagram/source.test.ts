import { describe, expect, test } from "bun:test";
import { readSource } from "../../../../src/core/markdown/diagram/source.ts";

describe("reading a fence's source", () => {
  test("the kinds drawn, by their first line", () => {
    const kinds = [
      "flowchart TD",
      "flowchart",
      "graph LR",
      "stateDiagram",
      "stateDiagram-v2",
      "C4Context",
      "C4Container",
      "C4Component",
      "C4Dynamic",
      "C4Deployment",
      "sequenceDiagram",
      "classDiagram",
      "flowchart-elk TD",
      "graphs",
      "stateDiagram-v3",
      "C4Contexts",
      "sequenceDiagrams",
    ].map((first) => readSource(`${first}\n  a`).kind);
    expect(kinds).toEqual([
      "flowchart",
      "flowchart",
      "flowchart",
      "state",
      "state",
      "c4",
      "c4",
      "c4",
      "c4",
      "c4",
      "sequence",
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });

  test("comments, directives and blank lines before the header are skipped", () => {
    const read = readSource(
      '\n%% a comment\n%%{init: {"theme": "forest"}}%%\n  graph TD %% here\n  a --> b %% there;',
    );
    expect(read.kind).toBe("flowchart");
    expect(read.header).toBe(3);
    expect(read.lines).toEqual(["", "", "", "graph TD", "a --> b"]);
  });

  test("front matter gives the title and keeps line numbers", () => {
    const read = readSource(
      '---\nconfig:\n  theme: dark\ntitle: "Quoted title"\n---\nsequenceDiagram\n  A->>B: x',
    );
    expect(read.title).toBe("Quoted title");
    expect(read.kind).toBe("sequence");
    expect(read.header).toBe(5);
    expect(read.lines.slice(0, 5)).toEqual(["", "", "", "", ""]);
  });

  test("front matter that is never closed hides the rest", () => {
    expect(readSource("---\ntitle: x\nflowchart TD\n  a").kind).toBeNull();
  });

  test("accessibility lines are blanked, a description block included", () => {
    const read = readSource(
      "flowchart TD\n  accTitle: T\n  accDescr: D\n  accDescr {\n    long\n  }\n  a",
    );
    expect(read.lines).toEqual(["flowchart TD", "", "", "", "", "", "a"]);
  });

  test("line breaks of every kind count as lines", () => {
    expect(readSource("graph TD\r\n  a\r  b\n  c").lines).toEqual(["graph TD", "a", "b", "c"]);
  });
});
