// The kit itself draws raw text.
export function Text({ children }: { children: string }) {
  return (
    <text>
      <span>{children}</span>
    </text>
  );
}

export function Line({ children }: { children: string }) {
  return <text content={children} />;
}
