import SYNTAX_REFERENCE from "../../core/markdown/syntax.md" with { type: "text" };
import { useScreen } from "../shell/screen-place.tsx";
import { Reader } from "../widgets/markdown/reader.tsx";

// It holds focus whenever it is on top: the reader is its only part.
const KEEP_FOCUS = () => {};

/** The `syntax` screen: the shipped syntax reference in a read-only reader. */
export function SyntaxScreen() {
  const { isTop, active } = useScreen();
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Reader
        title="Syntax reference"
        body={SYNTAX_REFERENCE}
        readOnly
        focused={isTop}
        onFocusRequest={KEEP_FOCUS}
        active={active}
      />
    </box>
  );
}
