import { useLingui } from "@lingui/react/macro";
import { Icon } from "../../ui/Icon";
import { formatBytes } from "../../ui/paths";
import type { DocumentHandle, LiveContributions, ViewerDefinition } from "../../viewers/types";
import { Columns } from "./Columns";
import { KeepAsItCame } from "./Original";
import { baseName } from "./types";
import { UsedIn } from "./UsedIn";
import { changedAt } from "./when";

/** The Details tab of the dock: the facts of the open file. */
export function FileDetails({
  document,
  viewer,
  live,
  leaveFor,
}: {
  document: DocumentHandle | undefined;
  viewer: ViewerDefinition | undefined;
  /** What the open viewer knows better than the server (the rows as they are now, the length of a video). */
  live: LiveContributions | undefined;
  /** Goes to another place, asking first. */
  leaveFor(place: string, go: () => void): void;
}) {
  const { t } = useLingui();
  if (document === undefined || viewer === undefined)
    return (
      <div className="dock-scroll">
        <p className="meta">{t`Open a file to see what it is, where it came from and when it changed.`}</p>
      </div>
    );
  const described = viewer.describe(document);
  const { came } = document.read;
  const cameFacts = (from: NonNullable<typeof came>): (readonly [string, string])[] => {
    const at = changedAt(from.at);
    return [
      [t`Came from`, `${from.computer}, ${from.path}`],
      [t`Copied`, from.changed ? t`${at}, and changed here since` : at],
      ...(from.line === undefined ? [] : [[t`Run before it`, from.line] as const]),
      ...(from.number === undefined ? [] : [[t`Job`, from.number] as const]),
      ...(from.modules === undefined ? [] : [[t`Modules`, from.modules.join(", ")] as const]),
    ];
  };
  const text = live?.text ?? described.text;
  const facts: readonly (readonly [string, string])[] = [
    [t`Place`, document.path],
    [t`Size`, live?.size ?? described.size],
    ...(text === undefined ? [] : ([[t`Text`, text]] as const)),
    [t`Changed`, changedAt(document.read.modified)],
    ...(live?.facts ?? []),
    ...(came === undefined ? [] : cameFacts(came)),
  ];
  const list = (
    <dl className="fx-facts">
      {facts.map(([name, value], place) => (
        // A file may give one of its own facts the name of another: what tells them apart is their place.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <div key={place} style={{ display: "contents" }}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <div className="dock-scroll">
      {live?.details === undefined ? (
        <>
          <p className="fx-title">{baseName(document.path)}</p>
          {list}
          <UsedIn key={`used ${document.path}`} path={document.path} leaveFor={leaveFor} />
          {live?.columns !== undefined && (
            <Columns key={document.path} path={document.path} names={live.columns} />
          )}
          <KeepAsItCame document={document} />
        </>
      ) : (
        <>
          {live.details}
          <details className="ref-fold">
            <summary>
              <Icon name="chevron-right" size="sm" className="twisty" />
              <span className="label">{t`This file`}</span>
              <span className="meta">{formatBytes(document.read.bytes)}</span>
            </summary>
            {list}
          </details>
        </>
      )}
    </div>
  );
}
