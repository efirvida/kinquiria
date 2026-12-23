import { useLingui } from "@lingui/react/macro";
import type { DocumentHandle, LiveContributions, ViewerDefinition } from "../../viewers/types";
import { baseName } from "./types";
import { changedAt } from "./when";

/** The Details tab of the dock: the facts of the open file. */
export function FileDetails({
  document,
  viewer,
  live,
}: {
  document: DocumentHandle | undefined;
  viewer: ViewerDefinition | undefined;
  /** What the open viewer knows better than the server (the rows as they are now, the length of a video). */
  live: LiveContributions | undefined;
}) {
  const { t } = useLingui();
  if (document === undefined || viewer === undefined) return <div className="dock-scroll" />;
  const described = viewer.describe(document);
  const text = live?.text ?? described.text;
  const facts: readonly (readonly [string, string])[] = [
    [t`Place`, document.path],
    [t`Size`, live?.size ?? described.size],
    ...(text === undefined ? [] : ([[t`Text`, text]] as const)),
    [t`Changed`, changedAt(document.read.modified)],
    ...(live?.facts ?? []),
  ];
  return (
    <div className="dock-scroll">
      <p className="fx-title">{baseName(document.path)}</p>
      <dl className="fx-facts">
        {facts.map(([name, value]) => (
          <div key={name} style={{ display: "contents" }}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
