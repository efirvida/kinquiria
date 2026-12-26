import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Icon } from "../../ui/Icon";
import { AskDialog } from "./NoteDialogs";

/** One thing that can be chosen: its name and where it is from. */
export interface Choice {
  readonly key: string;
  readonly name: string;
  readonly meta: string;
}

/**
 * Chooses one thing of a list that is searched (map-page.js `choose`, ledger.html `#pick`): a note, a passage, a
 * reference, a claim or a file. Whoever asks says what matches the words typed.
 */
export function ChooseDialog<T extends Choice>({
  title,
  search,
  action,
  rows,
  query,
  onQuery,
  loading,
  failure,
  empty,
  note,
  onPick,
  onClose,
}: {
  title: string;
  /** The name of the search field. */
  search: string;
  /** The words of the button. */
  action: string;
  rows: readonly T[];
  query: string;
  onQuery(query: string): void;
  loading: boolean;
  failure?: string | undefined;
  /** What is said when there is nothing to choose from, before anything is typed. */
  empty?: string;
  /** What can be chosen and what cannot, under the list. */
  note?: string | undefined;
  onPick(row: T): void;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState<string>();
  const picked = rows.find(({ key }) => key === chosen) ?? rows[0];
  return (
    <AskDialog
      title={title}
      action={action}
      ready={picked !== undefined}
      act={async () => {
        if (picked !== undefined) onPick(picked);
      }}
      onClose={onClose}
    >
      <div className="field">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          data-autofocus
          aria-label={search}
          placeholder={search}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <div className="np-choices np-pick" role="radiogroup" aria-label={title}>
        {rows.map(({ key, name, meta }) => (
          <label className="np-choice" key={key}>
            <input
              type="radio"
              name="np-pick"
              checked={key === picked?.key}
              onChange={() => setChosen(key)}
            />
            <span>
              <b>{name}</b>
              <span className="meta">{meta}</span>
            </span>
          </label>
        ))}
      </div>
      {note !== undefined && <p className="meta">{note}</p>}
      {failure !== undefined ? (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {failure}
        </p>
      ) : (
        rows.length === 0 &&
        !loading && (
          <p className="dialog-note">
            {query.trim() === "" && empty !== undefined ? empty : t`Nothing matches.`}
          </p>
        )
      )}
    </AskDialog>
  );
}
