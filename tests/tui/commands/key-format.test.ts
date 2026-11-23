import { describe, expect, test } from "bun:test";
import { formatKey, formatKeyGroup } from "../../../src/tui/commands/key-format.ts";

describe("formatKey", () => {
  test("gives each named key its short form", () => {
    const forms = Object.fromEntries(
      [
        "up",
        "down",
        "left",
        "right",
        "return",
        "escape",
        "delete",
        "backspace",
        "pageup",
        "pagedown",
        "home",
        "end",
        "tab",
        "space",
        "?",
        "q",
      ].map((name) => [name, formatKey({ name })]),
    );
    expect(forms).toEqual({
      up: "↑",
      down: "↓",
      left: "←",
      right: "→",
      return: "enter",
      escape: "esc",
      delete: "del",
      backspace: "⌫",
      pageup: "pgup",
      pagedown: "pgdn",
      home: "home",
      end: "end",
      tab: "tab",
      space: "space",
      "?": "?",
      q: "q",
    });
  });

  test("writes ctrl+, alt+ and cmd+ before the key and ⇧ next to it", () => {
    expect(formatKey({ name: "r", ctrl: true })).toBe("ctrl+r");
    expect(formatKey({ name: "k", ctrl: true })).toBe("ctrl+k");
    expect(formatKey({ name: "c", ctrl: true }, "macos")).toBe("ctrl+c");
    expect(formatKey({ name: "up", shift: true })).toBe("⇧↑");
    expect(formatKey({ name: "tab", shift: true })).toBe("⇧tab");
    expect(formatKey({ name: "o", shift: true })).toBe("⇧o");
    expect(formatKey({ name: "k", ctrl: true, shift: true })).toBe("ctrl+⇧k");
    expect(formatKey({ name: "left", meta: true })).toBe("alt+←");
    expect(formatKey({ name: "backspace", super: true }, "macos")).toBe("cmd+⌫");
    expect(formatKey({ name: "s", super: true }, "linux")).toBe("super+s");
    expect(formatKey({ name: "return", ctrl: true, meta: true, shift: true })).toBe(
      "ctrl+alt+⇧enter",
    );
  });
});

describe("formatKeyGroup", () => {
  test("runs one-cell keys with the same modifiers together, the arrows in order", () => {
    const arrows = ["right", "left", "down", "up"].map((name) => ({ name }));
    expect(formatKeyGroup(arrows)).toBe("↑↓←→");
    expect(formatKeyGroup([{ name: "up" }, { name: "down" }])).toBe("↑↓");
    expect(formatKeyGroup([{ name: "[" }, { name: "]" }])).toBe("[]");
    expect(
      formatKeyGroup([
        { name: "up", shift: true },
        { name: "down", shift: true },
      ]),
    ).toBe("⇧↑↓");
  });

  test("separates keys that do not run together with /", () => {
    expect(formatKeyGroup([{ name: "pageup" }, { name: "pagedown" }])).toBe("pgup/pgdn");
    expect(formatKeyGroup([{ name: "up" }, { name: "down", shift: true }])).toBe("↑/⇧↓");
    expect(formatKeyGroup([])).toBe("");
  });
});
