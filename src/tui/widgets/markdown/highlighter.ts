import { type SimpleHighlight, TreeSitterClient } from "@opentui/core";
import {
  type CodeFiletype,
  isTokenizerFiletype,
  type SyntaxSpan,
  syntaxSpans,
  tokenizeCode,
} from "../../../core/syntax.ts";
import type { Logger } from "../../../log/logger.ts";

/** The part of OpenTUI's Tree-sitter client the highlighter uses. */
export interface CodeClient {
  highlightOnce(
    content: string,
    filetype: string,
  ): Promise<{ highlights?: SimpleHighlight[]; warning?: string; error?: string }>;
  destroy(): Promise<void>;
}

export interface CodeRequest {
  readonly filetype: CodeFiletype;
  readonly text: string;
}

/** Colours code blocks: asks the client once per text, and keeps the latest answers. */
export interface CodeHighlighter {
  /** The colours of a text, once they came; none while they have not, or when they never will. */
  colours(filetype: CodeFiletype, text: string): readonly SyntaxSpan[] | undefined;
  /**
   * Asks for the colours of texts, each at most once; gives each block's colours, or none for a
   * block whose colours do not come, which stays plain. It never rejects.
   */
  request(blocks: readonly CodeRequest[]): Promise<(readonly SyntaxSpan[] | undefined)[]>;
  /** Stops the client, if it started, and waits for it to stop. */
  dispose(): Promise<void>;
}

export interface HighlighterOptions {
  /** Makes the client, at the first request. */
  readonly client: () => CodeClient;
  /** Requests wait for it: the first frame, so the client never delays it. */
  readonly ready?: Promise<unknown>;
  /** How long a request, or the client's destroy, may take. */
  readonly timeoutMs?: number;
  readonly log?: Pick<Logger, "warn">;
}

export const HIGHLIGHT_TIMEOUT_MS = 3_000;
const KEPT_TEXTS = 200;

class TimedOut extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: Timer | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new TimedOut()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

const keyOf = (filetype: CodeFiletype, text: string) => `${filetype}\n${text}`;

/**
 * A highlighter over a client made at the first request. A request that fails leaves its text
 * plain and writes one log line; one that times out, or a client that cannot be made, also stops
 * the highlighter, and every later text stays plain. Once stopped, a failure logs nothing more.
 */
export function createHighlighter(options: HighlighterOptions): CodeHighlighter {
  const timeoutMs = options.timeoutMs ?? HIGHLIGHT_TIMEOUT_MS;
  // A text that failed is kept as null, so it is not asked for again.
  const answers = new Map<string, readonly SyntaxSpan[] | null>();
  const pending = new Map<string, Promise<readonly SyntaxSpan[] | null>>();
  let client: CodeClient | undefined;
  let stopped = false;
  let stopping: Promise<void> | undefined;

  function keep(key: string, spans: readonly SyntaxSpan[] | null): void {
    if (answers.size >= KEPT_TEXTS) {
      const oldest = answers.keys().next().value;
      if (oldest !== undefined) answers.delete(oldest);
    }
    answers.set(key, spans);
  }

  function stop(): Promise<void> {
    stopped = true;
    if (stopping === undefined) {
      const running = client;
      client = undefined;
      stopping = withTimeout(running?.destroy() ?? Promise.resolve(), timeoutMs).catch(() => {});
    }
    return stopping;
  }

  async function ask({ filetype, text }: CodeRequest, key: string) {
    try {
      await options.ready;
      if (stopped) return null;
      client ??= options.client();
      const answer = await withTimeout(client.highlightOnce(text, filetype), timeoutMs);
      if (answer.highlights === undefined || answer.error !== undefined) {
        throw new Error("no highlights");
      }
      const spans = syntaxSpans(answer.highlights);
      keep(key, spans);
      return spans;
    } catch (error) {
      // A request the stop cut short, as at quit, is no failure of its own.
      if (stopped) return null;
      const timedOut = error instanceof TimedOut;
      keep(key, null);
      options.log?.warn("tui.highlight-failed", { timedOut, chars: text.length });
      // A worker that hangs, or one that cannot start, is not tried again.
      if (timedOut || client === undefined) await stop();
      return null;
    }
  }

  function localColours(filetype: CodeFiletype, text: string): readonly SyntaxSpan[] | undefined {
    if (!isTokenizerFiletype(filetype)) return undefined;
    const key = keyOf(filetype, text);
    const known = answers.get(key);
    if (known !== undefined) return known ?? undefined;
    const spans = tokenizeCode(filetype, text);
    keep(key, spans);
    return spans;
  }

  return {
    colours(filetype, text) {
      const local = localColours(filetype, text);
      if (local !== undefined) return local;
      return answers.get(keyOf(filetype, text)) ?? undefined;
    },
    async request(blocks) {
      return Promise.all(
        blocks.map(async (block) => {
          const local = localColours(block.filetype, block.text);
          if (local !== undefined) return local;
          const key = keyOf(block.filetype, block.text);
          const known = answers.get(key);
          if (known !== undefined) return known ?? undefined;
          if (stopped) return undefined;
          let promise = pending.get(key);
          if (promise === undefined) {
            promise = ask(block, key).finally(() => pending.delete(key));
            pending.set(key, promise);
          }
          return (await promise) ?? undefined;
        }),
      );
    },
    dispose: stop,
  };
}

/**
 * OpenTUI's client, writing only under `dataPath`. The worker is named so that the environment
 * cannot swap it (`OTUI_TREE_SITTER_WORKER_PATH`); no parser is ever added, so the client knows
 * only the bundled grammars, which it reads from OpenTUI's own files and never downloads.
 */
export function treeSitterClient(dataPath: string): CodeClient {
  return new TreeSitterClient({
    dataPath,
    workerPath: import.meta.resolve("@opentui/core/parser.worker"),
  });
}
