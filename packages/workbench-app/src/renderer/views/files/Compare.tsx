import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useMemo } from "react";
import { useReading } from "../../bridge/bridge";
import { LineDiff } from "../../ui/Diff";
import { differences } from "../../ui/diff-rows";
import { Failure } from "../../ui/Failure";
import type { DocumentHandle, HostApi } from "../../viewers/types";

/** What the open text is compared with: the file on disk, the last snapshot of the project, how a table came, another
 * file, or one of its versions. */
export type Against =
  | "disk"
  | "snapshot"
  | "came"
  | { readonly path: string }
  | { readonly version: string; readonly name: string };

/** The other text; `undefined` when there is none to compare with. */
async function read(
  request: HostApi["request"],
  path: string,
  against: Against,
): Promise<string | undefined> {
  if (against === "snapshot") return (await request("files.snapshot", { path })).text;
  if (against === "came") {
    const { named } = await request("history.list", { path });
    const first = named.find(({ own }) => own === "as-came");
    return first && (await request("history.read", { path, id: first.id })).text;
  }
  if (typeof against === "object" && "version" in against)
    return (await request("history.read", { path, id: against.version })).text;
  const other = against === "disk" ? path : against.path;
  const { content } = await request("files.read2", { path: other, as: "text" });
  return content !== undefined && "text" in content ? content.text : undefined;
}

/**
 * What differs between the open text and another one, in place of the viewer until the person goes back (files-text.html
 * #compare). What the other text has can be taken into the open one, place by place.
 */
export function Compare({
  document,
  against,
  onBack,
}: {
  document: DocumentHandle;
  against: Against;
  onBack(): void;
}) {
  const { t } = useLingui();
  // The other version is read again when the file changes outside once more.
  const version = document.conflict?.revision ?? document.revision;
  const { data: other, error } = useReading(
    JSON.stringify([document.path, against, version]),
    async (request) => ({ text: await read(request, document.path, against) }),
  );

  const mine = document.text ?? "";
  const places = useMemo(
    () => (other?.text === undefined ? undefined : differences(other.text, mine)),
    [other, mine],
  );
  const name =
    against === "snapshot"
      ? t`the last snapshot`
      : against === "came"
        ? t`the file as it came`
        : against !== "disk"
          ? "version" in against
            ? t`its version “${against.name}”`
            : against.path
          : document.conflict === undefined
            ? t`what is saved`
            : t`the other version`;
  return (
    <section className="fx-compare" aria-label={t`Compared with ${name}`}>
      <div className="fx-compare-head">
        <p>
          <Trans>
            Compared with <b>{name}</b>
          </Trans>{" "}
          {places !== undefined && places.length > 0 && (
            <span className="meta">
              {t`${plural(places.length, { one: "# difference", other: "# differences" })}`}
            </span>
          )}
        </p>
        {against === "came" && places !== undefined && places.length > 0 && (
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => other?.text !== undefined && document.setText(other.text)}
          >
            <Trans>Use all of it</Trans>
          </button>
        )}
        <button className="btn btn-sm" type="button" onClick={onBack}>
          <Trans>Back to the file</Trans>
        </button>
      </div>
      {error !== undefined ? (
        <Failure>{error}</Failure>
      ) : places === undefined ? (
        other !== undefined && (
          <p className="fx-empty">
            {against === "snapshot" ? (
              <Trans>The last snapshot does not have this file.</Trans>
            ) : against === "came" ? (
              <Trans>It was not changed here, so it is as it came.</Trans>
            ) : (
              <Trans>That file cannot be read as text here.</Trans>
            )}
          </p>
        )
      ) : places.length === 0 ? (
        <p className="fx-empty">
          <Trans>The two texts say the same.</Trans>
        </p>
      ) : (
        <>
          <p className="meta">
            <span className="gutter" aria-hidden="true">
              −
            </span>{" "}
            <Trans>the other text</Trans>{" "}
            <span className="gutter" aria-hidden="true">
              +
            </span>{" "}
            <Trans>the text you have open</Trans>
          </p>
          {places.map(({ line, rows, taken }, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two places can be at one line
            <div className="fx-place" key={`${line} ${at}`}>
              <div className="fx-place-head">
                <h3>
                  <Trans>Line {line}</Trans>
                </h3>
                <button
                  className="btn btn-sm btn-ghost"
                  type="button"
                  aria-label={t`Use the other text at line ${line}`}
                  onClick={() => document.setText(taken())}
                >
                  <Trans>Use the other text</Trans>
                </button>
              </div>
              <LineDiff rows={rows} label={t`Line ${line}`} by="by-1" />
            </div>
          ))}
        </>
      )}
    </section>
  );
}
