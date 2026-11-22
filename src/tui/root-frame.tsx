import { Footer } from "./commands/footer.tsx";

export function RootFrame() {
  return (
    <box border title="hacopa" flexGrow={1} paddingLeft={1} flexDirection="column">
      <box flexGrow={1} flexBasis={0} />
      <Footer />
    </box>
  );
}
