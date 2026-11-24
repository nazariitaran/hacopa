import { createContext, type ReactNode, useContext } from "react";
import type { CodeHighlighter } from "./highlighter.ts";

const HighlighterContext = createContext<CodeHighlighter | undefined>(undefined);

/** The highlighter readers colour their code blocks with; without one, code draws plain. */
export function HighlighterProvider(props: {
  readonly highlighter: CodeHighlighter | undefined;
  readonly children: ReactNode;
}) {
  return (
    <HighlighterContext.Provider value={props.highlighter}>
      {props.children}
    </HighlighterContext.Provider>
  );
}

export function useHighlighter(): CodeHighlighter | undefined {
  return useContext(HighlighterContext);
}
