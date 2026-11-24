import type { Logger } from "../log/logger.ts";
import { treeSitterFolder } from "../service/tree-sitter.ts";
import {
  type CodeHighlighter,
  createHighlighter,
  treeSitterClient,
} from "./widgets/markdown/highlighter.ts";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The app's highlighter: OpenTUI's Tree-sitter client, writing only in the data folder's
 * `tree-sitter/`, made at the first code block to colour once `ready` resolves.
 */
export function appHighlighter(
  env: Env,
  options: { readonly ready?: Promise<unknown>; readonly log?: Pick<Logger, "warn"> } = {},
): CodeHighlighter {
  const dataPath = treeSitterFolder(env);
  return createHighlighter({ client: () => treeSitterClient(dataPath), ...options });
}
