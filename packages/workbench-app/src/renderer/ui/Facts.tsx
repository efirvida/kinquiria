import { formatBytes } from "./paths";

/** A term and its value, one fact per row (the `facts` list of the file viewers). */
export function Facts({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="facts">
      {items.map(([term, value]) => (
        <div className="fact" key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What is known of a file that is only bytes: its size and its type. */
export function BinaryFacts({
  bytes,
  mediaType,
}: {
  bytes: number;
  mediaType: string | undefined;
}) {
  return (
    <div className="file-facts">
      <Facts
        items={[
          ["Size", formatBytes(bytes)],
          ["Type", mediaType ?? "Unknown"],
        ]}
      />
    </div>
  );
}
