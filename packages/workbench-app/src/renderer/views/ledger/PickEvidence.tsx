import { useLingui } from "@lingui/react/macro";
import { useMemo, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { ChooseDialog } from "../notes/ChooseDialog";
import { normalForm } from "../notes/note-tags";

/** What was chosen as evidence: the note it is marked with, and where it is ("Okonkwo 2019, page 7"). */
export interface Picked {
  readonly note: string;
  readonly place: string;
}

/** Chooses evidence for a claim (ledger.html #pick-passage, #pick-note): a passage by its words, or by what was noted on it. */
export function PickEvidence({
  kind,
  taken,
  onPick,
  onClose,
}: {
  kind: "passage" | "note";
  /** The notes that are already in the list of the claim. */
  taken: readonly string[];
  onPick(picked: Picked): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const { data, loading, error } = useRequest("ledger.passages", {});
  const rows = useMemo(() => {
    const wanted = normalForm(query);
    return (data?.passages ?? []).flatMap(({ note, source, page, quote, text }) => {
      const words = kind === "note" ? text : quote && `“${quote}”`;
      const meta = t`${source}, page ${page}`;
      if (words === undefined || taken.includes(note)) return [];
      return normalForm(`${words} ${meta}`).includes(wanted)
        ? [{ key: note, name: words, meta }]
        : [];
    });
  }, [data, kind, query, taken, t]);
  return (
    <ChooseDialog
      title={kind === "note" ? t`Add a note` : t`Add a passage`}
      search={kind === "note" ? t`Search your notes` : t`Search your passages`}
      action={t`Add`}
      rows={rows}
      query={query}
      onQuery={setQuery}
      loading={loading}
      failure={error}
      empty={
        kind === "note"
          ? t`No notes on a passage yet. Open a PDF of your library, select some text and choose Note.`
          : t`No passages yet. Open a PDF of your library, select some text and choose Highlight.`
      }
      onPick={({ key, meta }) => onPick({ note: key, place: meta })}
      onClose={onClose}
    />
  );
}
