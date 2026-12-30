import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { goClaim, goFile, noteHref } from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";

type Use = Methods["files.uses"]["result"]["uses"][number];

const ICONS: Record<Use["kind"], IconName> = {
  claim: "list-checks",
  note: "note",
  manuscript: "file-text",
  map: "map",
  figure: "image",
  notebook: "notebook",
  file: "file-text",
  kept_figure: "image",
  kept_table: "table",
};

/** What names a file, or rests on it, one by one. */
export function Uses({
  uses,
  onOpen,
}: {
  uses: readonly Use[];
  /** Goes to one of them; without it they are only named. */
  onOpen?: ((use: Use) => void) | undefined;
}) {
  const { t } = useLingui();
  const said = ({ kind, name }: Use): string => {
    if (kind === "claim") return t`Claim ${name}`;
    if (kind === "note") return t`Note: ${name}`;
    if (kind === "kept_figure") return t`Figure: ${name}`;
    return kind === "kept_table" ? t`Table: ${name}` : name;
  };
  return (
    <ul className="fx-checks">
      {uses.map((use) => (
        <li key={`${use.kind} ${use.name}`}>
          <Icon name={ICONS[use.kind]} />
          {onOpen === undefined ? (
            said(use)
          ) : (
            <button className="cite" type="button" onClick={() => onOpen(use)}>
              {said(use)}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Where the open file is used (files.html). The whole project is read for it, so it is looked for when a person opens it. */
export function UsedIn({
  path,
  leaveFor,
}: {
  path: string;
  leaveFor(place: string, go: () => void): void;
}) {
  const { t } = useLingui();
  const [asked, setAsked] = useState(false);
  const read = useRequest("files.uses", asked ? { path } : null);
  const uses = read.data?.uses;
  const open = ({ kind, name, path: file }: Use) => {
    if (kind === "claim") leaveFor(t`Claims`, () => goClaim(name));
    else if (kind === "note" && file !== undefined)
      leaveFor(t`Notes`, () => {
        window.location.hash = noteHref(file);
      });
    else goFile(file);
  };
  return (
    <Fold
      label={t`Used in`}
      onToggle={(open) => open && setAsked(true)}
      end={
        uses !== undefined &&
        uses.length > 0 && (
          <span className="meta">
            <Plural value={uses.length} one="# place" other="# places" />
          </span>
        )
      }
    >
      {read.error !== undefined ? (
        <p className="notice is-error" role="alert">
          {read.error}
        </p>
      ) : uses === undefined ? (
        <p className="meta">
          <Trans>Looking…</Trans>
        </p>
      ) : uses.length === 0 ? (
        <p className="meta">
          <Trans>Nothing in the project names it.</Trans>
        </p>
      ) : (
        <Uses uses={uses} onOpen={open} />
      )}
      {read.data?.incomplete === true && (
        <p className="meta">
          <Trans>The project has more than what was looked at.</Trans>
        </p>
      )}
    </Fold>
  );
}
