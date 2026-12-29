import { useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { type Choice, ChooseDialog } from "../../ui/ChooseDialog";
import { plainWords } from "../../ui/plain-words.ts";
import { useTheorems } from "../../ui/theorems";
import { type KeptChoice, madeBy } from "../../viewers/manuscript/references";
import { type EvidenceKind, placed, useEvidenceKinds } from "./evidence-kinds";

/** What was chosen: the note a passage is marked with, or the reference of a result, or a theorem as `proofKey` writes it; and where it is. */
export interface Picked {
  readonly kind: EvidenceKind;
  readonly key: string;
  /** "Okonkwo 2019, page 7" */
  readonly place: string;
}

interface PickProps {
  /** What is already in the list of the claim, by its key. */
  readonly taken: readonly string[];
  onPick(picked: Picked): void;
  onClose(): void;
}

/** Chooses evidence for a claim (ledger.html #pick-passage, #pick-note, #pick-result, #pick-proof). */
export function PickEvidence({ kind, ...props }: { kind: EvidenceKind } & PickProps) {
  if (kind === "proof") return <PickProof {...props} />;
  return kind === "result" ? <PickResult {...props} /> : <PickPassage kind={kind} {...props} />;
}

/** The theorems Lean accepted, as their files are now. */
function PickProof({ taken, onPick, onClose }: PickProps) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { rows, search, empty, loading, error } = useTheorems();
  const { own } = useEvidenceKinds();
  return (
    <ChooseDialog
      title={t`Add a proof`}
      search={search}
      action={t`Add`}
      rows={offered(rows, query, taken)}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      empty={empty}
      onPick={({ key, name, meta }) =>
        onPick({ kind: "proof", key, place: placed(own("proof", name), meta) })
      }
      onClose={onClose}
    />
  );
}

function PickPassage({ kind, taken, onPick, onClose }: { kind: "passage" | "note" } & PickProps) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("ledger.passages", {});
  const rows = useMemo(
    () =>
      (data?.passages ?? []).flatMap(({ note, source, page, quote, text }): Choice[] => {
        const name = kind === "note" ? text : quote && `“${quote}”`;
        return name === undefined ? [] : [{ key: note, name, meta: t`${source}, page ${page}` }];
      }),
    [data, kind, t],
  );
  return (
    <ChooseDialog
      title={kind === "note" ? t`Add a note` : t`Add a passage`}
      search={kind === "note" ? t`Search your notes` : t`Search your passages`}
      action={t`Add`}
      rows={offered(rows, query, taken)}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      empty={
        kind === "note"
          ? t`No notes on a passage yet. Open a PDF of your library, select some text and choose Note.`
          : t`No passages yet. Open a PDF of your library, select some text and choose Highlight.`
      }
      onPick={({ key, meta }) => onPick({ kind, key, place: meta })}
      onClose={onClose}
    />
  );
}

/** What the project keeps, as the manuscript lists it; one whose file is gone or changed is not offered. */
function PickResult({ taken, onPick, onClose }: PickProps) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { own } = useEvidenceKinds();
  const figures = useRequest("manuscript.references", { type: "figure" });
  const tables = useRequest("manuscript.references", { type: "table" });
  const rows = useMemo(() => {
    const kept: readonly KeptChoice[] = [
      ...(figures.data?.type === "figure" ? figures.data.figures : []),
      ...(tables.data?.type === "table" ? tables.data.tables : []),
    ];
    return kept
      .filter(({ state }) => state !== "missing" && state !== "changed")
      .map((row) => {
        const from = madeBy(row);
        const estimated = "estimate" in row && row.estimate !== undefined;
        return {
          key: row.id,
          name: row.title,
          from,
          meta: estimated ? t`${from}, estimated` : from,
        };
      });
  }, [figures.data, tables.data, t]);
  return (
    <ChooseDialog
      title={t`Add a result`}
      search={t`Search your results`}
      action={t`Add`}
      rows={offered(rows, query, taken)}
      query={query}
      onQuery={setQuery}
      loading={figures.loading || tables.loading}
      failure={figures.error ?? tables.error}
      empty={t`No results yet. Keep a figure or a table of a notebook, or read one from a figure of a paper.`}
      onPick={({ key, name }) => {
        const from = rows.find((row) => row.key === key)?.from;
        onPick({ kind: "result", key, place: placed(own("result", name), from) });
      }}
      onClose={onClose}
    />
  );
}

const offered = (rows: readonly Choice[], query: string, taken: readonly string[]) => {
  const wanted = plainWords(query);
  return rows.filter(
    ({ key, name, meta }) => !taken.includes(key) && plainWords(`${name} ${meta}`).includes(wanted),
  );
};
