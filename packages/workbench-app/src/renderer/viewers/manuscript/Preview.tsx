import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { baseName } from "../../ui/paths";
import { RetractionMark } from "../../ui/RetractionMark";
import type { HostApi } from "../types";
import { authorOf } from "./citations";
import { checksDone, Facts, openPdf, sourceOf, useAnswer } from "./Details";
import { latexOf } from "./objects";
import { PickTable } from "./PickTable";
import {
  grouped,
  type KeptChoice,
  madeBy,
  ownFacts,
  ownNumber,
  placeOf,
  type ValueChoice,
} from "./references";
import { usePicture } from "./usePicture";

export type SourceRow = Methods["library.sources"]["result"]["rows"][number];
type Listed = Methods["manuscript.references"]["result"];
export type NoteChoice = Extract<Listed, { type: "note" }>["notes"][number];
export type PassageChoice = Extract<Listed, { type: "passage" }>["passages"][number];

/** What the chosen row stands for. */
export type Shown =
  | { readonly kind: "citation"; readonly source: SourceRow }
  | { readonly kind: "passage"; readonly passage: PassageChoice }
  | { readonly kind: "value"; readonly value: ValueChoice }
  | { readonly kind: "figure" | "table"; readonly kept: KeptChoice }
  | { readonly kind: "note"; readonly note: NoteChoice }
  | { readonly kind: "label"; readonly label: LabelAt };

/** A label of the manuscript and its file: the open one, or another as it is saved. */
type LabelAt = Methods["manuscript.structure"]["result"]["labels"][number];

interface Around {
  readonly host: HostApi;
  /** The open file, and its text as it is on screen. */
  readonly path: string;
  readonly text: string;
  /** How many times the manuscript cites a key. */
  cited(key: string): number;
  /** Closes the window before the person is taken somewhere else. */
  onLeave(): void;
}

/** How many rows of a table are enough to know it. */
const ROWS = 5;

function Citation({ source, host, cited, onLeave }: Around & { source: SourceRow }) {
  const { t } = useLingui();
  const { qualifiedRef } = source;
  const answer = useAnswer(qualifiedRef, () => host.request("library.source", { qualifiedRef }));
  const metadata = answer?.metadata;
  const authors =
    metadata?.authors.join(metadata.authors.some((name) => name.includes(",")) ? "; " : ", ") ||
    authorOf(source);
  const times = cited(source.citeKey);
  const pdf = source.pdf === "attached";
  const abstract = metadata?.abstract;
  return (
    <>
      <b>{source.title}</b>
      {authors && <p>{authors}</p>}
      <p className="meta">{[source.venue, source.year].filter(Boolean).join(" · ")}</p>
      {(metadata?.retraction?.mark ?? source.retraction) !== undefined && (
        <p>
          <RetractionMark mark={metadata?.retraction?.mark ?? source.retraction} />
        </p>
      )}
      {abstract && <p className="pick-text">{abstract}</p>}
      {times > 0 && (
        <p className="meta">
          <Plural
            value={times}
            one="Cited # time in this manuscript"
            other="Cited # times in this manuscript"
          />
        </p>
      )}
      {answer !== undefined && (!abstract || !pdf) && (
        <p className="meta">
          {abstract
            ? t`No PDF in your library.`
            : pdf
              ? t`No abstract in your library.`
              : t`No abstract and no PDF in your library.`}
        </p>
      )}
      {pdf && (
        <div className="det-actions">
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => {
              onLeave();
              openPdf(host, t`Library`, source);
            }}
          >
            <Trans>Open the PDF</Trans>
          </button>
        </div>
      )}
    </>
  );
}

function Passage({ passage, host, onLeave }: Around & { passage: PassageChoice }) {
  const { t } = useLingui();
  const { citeKey, page, quote } = passage;
  const source = useAnswer(citeKey ?? "", async () =>
    citeKey === undefined ? null : sourceOf(host, citeKey),
  );
  const by = source ? [authorOf(source), source.year].filter(Boolean).join(", ") : passage.source;
  return (
    <>
      {quote !== undefined && <blockquote className="quote">{quote}</blockquote>}
      {source && <p>{source.title}</p>}
      <p className="meta">{page === undefined ? by : `${by}, ${t`p. ${page}`}`}</p>
      {source?.pdf === "attached" && (
        <div className="det-actions">
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => {
              onLeave();
              openPdf(
                host,
                t`Library`,
                source,
                page === undefined ? undefined : { page, quote: quote ?? "" },
              );
            }}
          >
            <Trans>Open the PDF</Trans>
          </button>
        </div>
      )}
    </>
  );
}

function Value({ value, host }: Around & { value: ValueChoice }) {
  const { t } = useLingui();
  const { entity } = value;
  const claim = useAnswer(entity, async () =>
    value.kind === "claim" ? host.request("ledger.claim", { id: entity }) : null,
  );
  const done = claim ? checksDone(claim) : 0;
  const { own } = value;
  if (own !== undefined)
    return (
      <>
        <p className="fx-title tnum">{ownNumber(own)}</p>
        <p>
          {placeOf(own)}, {own.resultTitle}
        </p>
        <Facts facts={ownFacts(own)} />
      </>
    );
  return (
    <>
      {value.value !== undefined && <p className="fx-title tnum">{grouped(value.value)}</p>}
      {claim && claim.text !== value.value && <p>{claim.text}</p>}
      {value.kind === "claim" && (
        <Facts facts={[[t`Claim`, claim ? t`${entity}, ${done} of 4 checks done` : entity]]} />
      )}
    </>
  );
}

function Kept({ kept, host, onLeave, ...rest }: Around & { kept: KeptChoice; table: boolean }) {
  const { t, i18n } = useLingui();
  const { artifact, notebook } = kept;
  const url = usePicture(host, rest.table ? undefined : artifact);
  const [size, setSize] = useState<{ url: string; text: string }>();
  const head = useAnswer(rest.table ? artifact : "", async () =>
    rest.table ? host.request("files.rows", { path: artifact, from: 0, count: ROWS }) : null,
  );
  const from = madeBy(kept);
  const format = kept.format.toUpperCase();
  const facts: [string, string][] = from === "" ? [] : [[t`From`, from]];
  if (kept.keptAt !== undefined)
    facts.push([
      t`Kept`,
      new Date(kept.keptAt).toLocaleString(i18n.locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    ]);
  if (!rest.table)
    facts.push([
      t`File`,
      size !== undefined && size.url === url ? `${format}, ${size.text}` : format,
    ]);
  else if (head) {
    const { totalRows: rows, columns } = head;
    facts.push([
      t`Size`,
      `${plural(rows, { one: "# row", other: "# rows" })}, ${plural(columns.length, { one: "# column", other: "# columns" })}`,
    ]);
  }
  return (
    <>
      {url !== undefined && (
        <div className="pick-img">
          <img
            src={url}
            alt=""
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
              setSize({ url, text: `${naturalWidth} × ${naturalHeight}` })
            }
          />
        </div>
      )}
      {head && <PickTable table={head} />}
      <b>{kept.title || kept.id}</b>
      {facts.length > 0 && <Facts facts={facts} />}
      {notebook !== undefined && (
        <div className="det-actions">
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => {
              onLeave();
              host.leaveTo("analysis", notebook, undefined, {
                id: kept.cell,
                number: kept.cellNumber,
              });
            }}
          >
            <Trans>Open the notebook</Trans>
          </button>
        </div>
      )}
    </>
  );
}

/** What a label names, as it is written, and where. */
export function Label({
  label,
  host,
  path,
  text,
}: Pick<Around, "host" | "path" | "text"> & { label: LabelAt }) {
  const { file, line, name } = label;
  const other = useAnswer(file === path ? "" : file, async () => {
    if (file === path) return null;
    const read = await host.request("files.read", { path: file });
    return read.kind === "text" ? read.text : null;
  });
  const latex = latexOf(file === path ? text : (other ?? ""), name);
  return (
    <>
      {latex !== undefined && <pre className="pick-code">{latex}</pre>}
      <p className="meta">
        <Trans>
          {baseName(file)}, line {line}
        </Trans>
      </p>
    </>
  );
}

/** A note as its words are printed. */
function Note({ note: { title, by, words = [] } }: { note: NoteChoice }) {
  const { t } = useLingui();
  return (
    <>
      <b>{title}</b>
      {words.map((paragraph, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the paragraphs of one note, which do not move.
        <p key={at}>{paragraph}</p>
      ))}
      <p className="meta">
        {by === "agent"
          ? t`An answer of the agent. The text says so, and that it is not evidence.`
          : t`Your note`}
      </p>
    </>
  );
}

/** What the chosen row is, so that the right one goes in without knowing its key (files-manuscript.html #insert-citation and the others). */
export function Preview({ shown, ...around }: Around & { shown: Shown }) {
  switch (shown.kind) {
    case "citation":
      return <Citation {...around} source={shown.source} />;
    case "passage":
      return <Passage {...around} passage={shown.passage} />;
    case "value":
      return <Value {...around} value={shown.value} />;
    case "label":
      return <Label {...around} label={shown.label} />;
    case "note":
      return <Note note={shown.note} />;
    default:
      return <Kept {...around} kept={shown.kept} table={shown.kind === "table"} />;
  }
}
