import {
  type ClipboardService,
  type CliRenderer,
  createClipboard,
  createHostClipboard,
  createRendererClipboardAdapter,
  type TerminalClipboardAdapter,
} from "@opentui/core";

export type ClipboardRead =
  | { readonly status: "text"; readonly text: string }
  | { readonly status: "empty" | "remote" | "failed" };

/** The app's clipboard: OpenTUI's clipboard service with the app's rules for a copy and a read. */
export interface AppClipboard {
  /** True when the host clipboard was written or the terminal was sent the text. */
  copy(text: string): Promise<boolean>;
  read(): Promise<ClipboardRead>;
  dispose(): Promise<void>;
}

/**
 * Over a remote session the host clipboard is the server's, not the clipboard of the person typing,
 * and OpenTUI reads it anyway. So there a copy goes to the terminal alone, a read is never made, and
 * the host service is never started: on a headless server it may not start at all.
 */
export function appClipboard(
  terminal: TerminalClipboardAdapter,
  service: () => ClipboardService,
): AppClipboard {
  let made: ClipboardService | undefined;
  const get = () => {
    made ??= service();
    return made;
  };
  const decoder = new TextDecoder();
  return {
    async copy(text) {
      if (terminal.remote) {
        try {
          return terminal.writeText(text, "clipboard").status === "attempted";
        } catch {
          return false;
        }
      }
      try {
        const result = await get().writeText(text, { destination: "best-available" });
        return result.host.status === "written" || result.terminal.status === "attempted";
      } catch {
        return false;
      }
    },
    async read() {
      if (terminal.remote) return { status: "remote" };
      try {
        const result = await get().read({ preferredTypes: ["text/plain"] });
        if (result.status === "read") {
          return { status: "text", text: decoder.decode(result.representation.bytes) };
        }
        return { status: result.status === "empty" ? "empty" : "failed" };
      } catch {
        return { status: "failed" };
      }
    },
    async dispose() {
      const disposed = made;
      made = undefined;
      await disposed?.dispose();
    },
  };
}

/** The system clipboard, through the host and the terminal; the host service starts on first use. */
export function systemClipboard(renderer: CliRenderer): AppClipboard {
  const terminal = createRendererClipboardAdapter(renderer);
  return appClipboard(terminal, () => createClipboard({ host: createHostClipboard(), terminal }));
}
