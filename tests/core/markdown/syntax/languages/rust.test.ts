import { describe, test } from "bun:test";
import { expectTokens } from "../spans.ts";

describe("the Rust tokenizer", () => {
  test("nested comments, attributes, items, lifetimes, macros and calls", () => {
    const code = [
      "/* outer /* inner */ still */ #![allow(dead_code)]",
      "#[derive(Debug)]",
      "pub struct Parser<'a, T: Display> { input: &'a str, r#type: T }",
      "const MAX_LEN: usize = 10;",
      "macro_rules! sq { ($x:expr) => { $x }; }",
      "async fn parse(&mut self) -> Result<Vec<u8>, Error> {",
      "  'outer: loop { break 'outer; }",
      "  let v = items.iter().collect::<Vec<_>>();",
      '  println!("{}", v.pos); fetch().await?;',
      "  match x { Some(y) if y!=1 => true, _ => Self::new() }",
      "}",
      "union Bits { a: u32 }",
      "a.union(b)",
    ].join("\n");
    expectTokens("rust", code, [
      ["/* outer /* inner */ still */", "syntaxComment"],
      ["allow", "syntaxType"],
      ["dead_code", null],
      ["derive", "syntaxType"],
      ["struct", "syntaxKeyword"],
      ["Parser", "syntaxType"],
      ["'a", "syntaxParameter"],
      ["T", "syntaxType"],
      ["&", "syntaxOperator"],
      ["'a", "syntaxParameter"],
      ["str", "syntaxType"],
      ["r#type", null],
      ["MAX_LEN", "syntaxNumber"],
      ["macro_rules!", "syntaxKeyword"],
      ["sq", "syntaxFunction"],
      ["$x", "syntaxProperty"],
      ["fn", "syntaxKeyword"],
      ["parse", "syntaxFunction"],
      ["->", "syntaxOperator"],
      ["Result", "syntaxType"],
      ["'outer", "syntaxParameter"],
      ["loop", "syntaxKeyword"],
      ["collect", "syntaxFunction"],
      ["println!", "syntaxFunction"],
      ["pos", "syntaxProperty"],
      ["await", "syntaxKeyword"],
      ["Some", "syntaxType"],
      ["y", null],
      ["y", null],
      ["!=", "syntaxOperator"],
      ["true", "syntaxNumber"],
      ["Self", "syntaxType"],
      ["new", "syntaxFunction"],
      ["union", "syntaxKeyword"],
      ["Bits", "syntaxType"],
      ["union", "syntaxFunction"],
    ]);
  });

  test("chars, strings, raw strings and numbers", () => {
    const code = [
      "'x' '\\'' '😀' b'\\n'",
      '"two\\n',
      'lines" r#"raw "q" \\n"# br"\\" after',
      "0xFFu8 1.5e3f32 1_000usize 0..=9 pair.0.1 42",
    ].join("\n");
    expectTokens("rust", code, [
      ["'x'", "syntaxString"],
      ["\\'", "syntaxEscape"],
      ["'😀'", "syntaxString"],
      ["b'", "syntaxString"],
      ["\\n", "syntaxEscape"],
      ['"two', "syntaxString"],
      ["\\n", "syntaxEscape"],
      ['lines"', "syntaxString"],
      ['r#"raw "q" \\n"#', "syntaxString"],
      ['br"\\"', "syntaxString"],
      ["after", null],
      ["0xFFu8", "syntaxNumber"],
      ["1.5e3f32", "syntaxNumber"],
      ["1_000usize", "syntaxNumber"],
      ["0", "syntaxNumber"],
      ["..=", "syntaxOperator"],
      ["9", "syntaxNumber"],
      ["0", "syntaxNumber"],
      [".", "syntaxPunctuation"],
      ["1", "syntaxNumber"],
      ["42", "syntaxNumber"],
    ]);
  });
});
