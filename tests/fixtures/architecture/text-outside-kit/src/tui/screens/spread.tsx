// A spread named content is no content prop.
export function Spread({ content }: { content: { title: string } }) {
  return <box {...content} flexGrow={1} />;
}
