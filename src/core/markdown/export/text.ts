import { sanitize } from "../../sanitize.ts";

export function oneLine(text: string): string {
  return sanitize(text).replace(/[\r\n\t]+/g, " ");
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Escapes `|` for GFM table cells, doubling any backslashes immediately before `|` so `\|` does
 * not become `\\|` (which GFM parses as an escaped backslash followed by a cell delimiter).
 */
export function escapeTableCell(text: string): string {
  return oneLine(text).replace(/(\\*)\|/g, "$1$1\\|");
}

/**
 * Escapes Mermaid flowchart quoted labels: HTML entities (`&`, `<`, `>`, `"`) and `%%` (which
 * Mermaid and hacopa's diagram parser strip as line comments even inside quotes).
 */
export function escapeMermaidLabel(text: string): string {
  return oneLine(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/%%/g, "&#37;&#37;");
}

export function isoDate(iso: string): string {
  return iso.length >= 10 ? iso.slice(0, 10) : iso;
}

export function isoDateTime(iso: string): string {
  if (iso.length >= 16 && iso[10] === "T") return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
  return iso;
}
