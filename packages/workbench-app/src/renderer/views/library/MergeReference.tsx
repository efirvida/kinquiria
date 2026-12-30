import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { isoDay } from "../../ui/day";
import { Icon } from "../../ui/Icon";
import { kindLabel } from "./bibliometrics-data";
import { LibraryDialog } from "./LibraryDialog";
import { kindOf } from "./library-import";
import { likeliest } from "./merge";
import { ActNotice } from "./RemoveReference";
import type { SourceDetail, SourceRow } from "./types";
import { useFieldLabels } from "./useFieldLabels";

type Difference = Methods["library.merge.preview"]["result"]["differ"][number];
type Field = Difference["field"];

const words = (field: Field, value: unknown): string =>
  Array.isArray(value)
    ? value.map(String).join("; ")
    : field === "entryType"
      ? kindOf(String(value))
      : String(value);

/** Two references of a library that are one work become one (library.html `#merge`): which one, and what is kept of each. */
export function MergeDialog({
  detail,
  chosen,
  onMerged,
  onClose,
}: {
  detail: SourceDetail;
  /** The other one, when the person already chose it. */
  chosen?: SourceRow | undefined;
  onMerged(): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const labels = useFieldLabels();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string>();
  const [kept, setKept] = useState<ReadonlySet<Field>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const { qualifiedRef, libraryId, libraryName, metadata } = detail;
  const found = useRequest("library.sources", {
    libraryId,
    ...(query.trim() === "" ? {} : { filter: query.trim() }),
  });
  const author = metadata.authors[0];
  const alike = (from: readonly SourceRow[], searched: boolean) =>
    likeliest({ title: metadata.title, author }, from, searched);
  const others = (found.data?.rows ?? []).filter((row) => row.qualifiedRef !== qualifiedRef);
  const searched = query.trim() !== "";
  const rows =
    chosen === undefined || searched
      ? alike(others, searched)
      : [
          ...alike([chosen], true),
          ...alike(
            others.filter((row) => row.qualifiedRef !== chosen.qualifiedRef),
            false,
          ),
        ];
  const other = rows.find((row) => row.qualifiedRef === picked) ?? rows[0];
  const compared = useRequest(
    "library.merge.preview",
    other === undefined ? null : { qualifiedRef, otherRef: other.qualifiedRef },
  );
  const differ = compared.data?.differ ?? [];
  const entryType = differ.find(({ field }) => field === "entryType")?.theirs;
  const claims = compared.data?.claims ?? [];
  const error = failed ?? found.error ?? compared.error;

  const choose = (ref: string) => {
    setPicked(ref);
    setKept(new Set());
  };
  const keep = (field: Field, theirs: boolean) => {
    const next = new Set(kept);
    if (theirs) next.add(field);
    else next.delete(field);
    setKept(next);
  };
  const merge = async () => {
    if (other === undefined) return;
    setBusy(true);
    setFailed(undefined);
    try {
      await bridge.request("library.merge", {
        qualifiedRef,
        otherRef: other.qualifiedRef,
        keep: [...kept],
      });
      onMerged();
    } catch (failure) {
      setFailed(messageOf(failure));
      setBusy(false);
    }
  };

  return (
    <LibraryDialog
      id="ref-merge"
      icon="merge"
      wide
      title={t`Merge with another reference`}
      note={t`For one work that is in ${libraryName} twice. Notes, files and claims of both stay, and you can split them again.`}
      onClose={onClose}
      actions={
        <>
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button
            className="btn btn-primary"
            type="button"
            disabled={busy || compared.data === undefined}
            onClick={() => void merge()}
          >
            <Trans>Merge</Trans>
          </button>
        </>
      }
    >
      <label className="field-label" htmlFor="merge-find">
        <Trans>The other reference</Trans>
      </label>
      <div className="field">
        <Icon name="search" />
        <input
          className="input"
          id="merge-find"
          type="search"
          data-autofocus=""
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {rows.length === 0 && found.data !== undefined ? (
        <p className="dialog-note">{t`Nothing matches.`}</p>
      ) : (
        <ul className="choices lb-pick">
          {rows.map((row) => (
            <li key={row.qualifiedRef}>
              <label className="choice">
                <input
                  type="radio"
                  name="merge"
                  checked={row === other}
                  onChange={() => choose(row.qualifiedRef)}
                />
                <span>
                  <b>{row.title}</b>
                  <span className="meta">
                    {[
                      row.firstAuthor,
                      row.year,
                      row === other && entryType !== undefined
                        ? words("entryType", entryType)
                        : row.workKind === "unknown"
                          ? undefined
                          : kindLabel(row.workKind),
                      row.sameAuthor ? t`same first author` : undefined,
                    ]
                      .filter((part) => part !== undefined && part !== "")
                      .join(" · ")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {differ.length > 0 && (
        <>
          <h3 className="ref-label">
            {t`${plural(differ.length, { one: "They differ in # field. Keep:", other: "They differ in # fields. Keep:" })}`}
          </h3>
          <table className="table is-wrap lb-differ" aria-label={t`Fields that differ`}>
            <tbody>
              {differ.map(({ field, mine, theirs }) => (
                <tr key={field}>
                  <th scope="row">{labels[field]}</th>
                  {[mine, theirs].map((value, index) => (
                    <td key={index === 0 ? "mine" : "theirs"}>
                      <label>
                        <input
                          type="radio"
                          name={`keep-${field}`}
                          checked={kept.has(field) === (index === 1)}
                          onChange={() => keep(field, index === 1)}
                        />{" "}
                        {words(field, value)}
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {claims.length > 0 && (
        <p className="lb-warn">
          <Icon name="alert" />
          {claims.length === 1
            ? t`${claims[0]} cites the other record. Its check of the passage has to be done again.`
            : t`${claims.join(", ")} cite the other record. Their checks of the passage have to be done again.`}
        </p>
      )}
      {error !== undefined && <ActNotice tone="error">{error}</ActNotice>}
    </LibraryDialog>
  );
}

/** Undoes the last join of a reference (library.html `#split`): what each of the two is again. */
export function SplitDialog({
  detail,
  onSplit,
  onClose,
}: {
  detail: SourceDetail;
  onSplit(): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { qualifiedRef } = detail;
  const preview = useRequest("library.split.preview", { qualifiedRef });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const error = failed ?? preview.error;
  const day = isoDay(preview.data?.at ?? "");
  const split = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      await bridge.request("library.split", { qualifiedRef });
      onSplit();
    } catch (failure) {
      setFailed(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <LibraryDialog
      id="ref-split"
      icon="split"
      title={t`Split into 2 records?`}
      note={preview.data && t`You joined them on ${day}. Each record goes back to what it was.`}
      onClose={onClose}
      actions={
        <>
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button
            className="btn btn-primary"
            type="button"
            data-autofocus=""
            disabled={busy}
            onClick={() => void split()}
          >
            <Trans context="two records">Split</Trans>
          </button>
        </>
      }
    >
      <ul className="dialog-list lb-records">
        {preview.data?.records.map((record, index) => (
          <li key={record.qualifiedRef}>
            <span>
              <b>{record.title}</b>
              <span className="meta">
                {[
                  record.year,
                  record.venue ??
                    (record.kind === undefined || record.kind === "unknown"
                      ? undefined
                      : kindLabel(record.kind)),
                  record.files > 0
                    ? t`${plural(record.files, { one: "# PDF", other: "# PDFs" })}`
                    : undefined,
                  index === 0 && record.notes > 0
                    ? t`${plural(record.notes, { one: "keeps the note made since", other: "keeps the # notes made since" })}`
                    : undefined,
                ]
                  .filter((part) => part !== undefined)
                  .join(" · ")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {error !== undefined && <ActNotice tone="error">{error}</ActNotice>}
    </LibraryDialog>
  );
}
