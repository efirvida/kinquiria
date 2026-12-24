import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { LineDiff } from "../../ui/Diff";
import { differences } from "../../ui/diff-rows";
import { Icon } from "../../ui/Icon";
import type { DocumentHandle, HostApi } from "../../viewers/types";

/** What the open text is compared with: the file on disk, the last snapshot of the project, or another file. */
export type Against = "disk" | "snapshot" | { readonly path: string };

/** The other text; `undefined` when there is none to compare with. */
async function read(
  request: HostApi["request"],
  path: string,
  against: Against,
): Promise<string | undefined> {
  if (against === "snapshot") return (await request("files.snapshot", { path })).text;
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
  const bridge = useBridge();
  const [other, setOther] = useState<{ readonly text: string | undefined }>();
  const [error, setError] = useState<string>();
  // The other version is read again when the file changes outside once more.
  const version = document.conflict?.revision ?? document.revision;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` asks for the text again.
  useEffect(() => {
    let current = true;
    setError(undefined);
    read((m, p) => bridge.request(m, p), document.path, against).then(
      (text) => current && setOther({ text }),
      (failure: unknown) => current && setError(messageOf(failure)),
    );
    return () => {
      current = false;
    };
  }, [bridge, document.path, against, version]);

  const mine = document.text ?? "";
  const places = useMemo(
    () => (other?.text === undefined ? undefined : differences(other.text, mine)),
    [other, mine],
  );
  const name =
    against === "snapshot"
      ? t`the last snapshot`
      : against !== "disk"
        ? against.path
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
        <button className="btn btn-sm" type="button" onClick={onBack}>
          <Trans>Back to the file</Trans>
        </button>
      </div>
      {error !== undefined ? (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      ) : places === undefined ? (
        other !== undefined && (
          <p className="fx-empty">
            {against === "snapshot" ? (
              <Trans>The last snapshot does not have this file.</Trans>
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
