import type { FlagSpec } from "../registry.ts";

export function includeArchived(what: string): FlagSpec {
  return { name: "include-archived", kind: "boolean", summary: `include archived ${what}` };
}

export const AUTHOR_FLAG: FlagSpec = {
  name: "author",
  kind: "string",
  value: "name",
  summary: "who wrote the comment; defaults to user setting name",
};

export const INBOX_FLAG: FlagSpec = {
  name: "inbox",
  kind: "boolean",
  summary: "flag the comment for the user in the Inbox",
};

export const FOLDER_FLAG: FlagSpec = {
  name: "folder",
  kind: "string",
  value: "path",
  summary: 'the folder it goes to; "" is the top level',
};

export function linesFlagSpec(what: string): FlagSpec {
  return {
    name: "lines",
    kind: "string",
    value: "range",
    summary: `show only these lines of the ${what}, numbered from 1: N-M, N- or N`,
  };
}

export const OUTPUT_FLAG: FlagSpec = {
  name: "output",
  kind: "string",
  value: "path",
  summary: "write the exported markdown to this file instead of stdout",
};
