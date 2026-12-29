import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { AskDialog } from "./AskDialog";
import { Icon } from "./Icon";

/** One thing that can be chosen: its name and where it is from. */
export interface Choice {
  readonly key: string;
  readonly name: string;
  readonly meta: string;
}

/** What choosing several changes: what is chosen stays at the top of the list, whatever is searched after. */
interface Several<T> {
  /** The words of the button, with how many are chosen. */
  action(chosen: number): string;
  /** The dialog stays open, and says why, when it cannot be done. */
  pick(rows: readonly T[]): Promise<unknown>;
}

/**
 * Chooses one thing of a list that is searched (map-page.js `choose`, ledger.html `#pick`): a note, a passage, a
 * reference, a claim or a file; or several (reviews.html#add-works). Whoever asks says what matches the words typed.
 */
export function ChooseDialog<T extends Choice>({
  title,
  about,
  search,
  action,
  several,
  rows,
  query,
  onQuery,
  loading,
  failure,
  empty,
  note,
  children,
  first,
  ready = true,
  beside,
  onPick,
  onClose,
}: {
  title: string;
  /** What choosing does, over the list. */
  about?: string;
  /** The name of the search field. */
  search: string;
  /** The words of the button, when one thing is chosen. */
  action?: string;
  several?: Several<T>;
  rows: readonly T[];
  query: string;
  onQuery(query: string): void;
  loading: boolean;
  failure?: string | undefined;
  /** What is said when there is nothing to choose from, before anything is typed. */
  empty?: string;
  /** What can be chosen and what cannot, under the list. */
  note?: string | undefined;
  /** What else is asked, under the list. */
  children?: ReactNode;
  /** The one that is chosen as it opens. */
  first?: string | undefined;
  /** Whether what it is chosen for is known yet. */
  ready?: boolean;
  /** What the one that is chosen is, under the list. */
  beside?(row: T): ReactNode;
  /** The dialog stays open, and says why, when it cannot be done. */
  onPick?(row: T): unknown;
  onClose(): void;
}) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState(first);
  const [basket, setBasket] = useState<readonly T[]>([]);
  const picked = rows.find(({ key }) => key === chosen) ?? rows[0];
  const isIn = (key: string) => basket.some((one) => one.key === key);
  const shown = [...basket.filter(({ key }) => !rows.some((row) => row.key === key)), ...rows];
  return (
    <AskDialog
      title={title}
      wide={beside !== undefined}
      action={several?.action(basket.length) ?? action ?? t`Add`}
      ready={ready && (several ? basket.length > 0 : picked !== undefined)}
      act={async () => {
        if (several) await several.pick(basket);
        else if (picked !== undefined) await onPick?.(picked);
      }}
      onClose={onClose}
    >
      {about !== undefined && <p className="dialog-note">{about}</p>}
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
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: both roles take a name */}
      <div
        className="np-choices np-pick"
        role={several ? "group" : "radiogroup"}
        aria-label={title}
      >
        {shown.map((row) => {
          const { key, name, meta } = row;
          return (
            <label className="np-choice" key={key}>
              <input
                type={several ? "checkbox" : "radio"}
                name="np-pick"
                checked={several ? isIn(key) : key === picked?.key}
                onChange={() =>
                  several
                    ? setBasket(
                        isIn(key) ? basket.filter((one) => one.key !== key) : [...basket, row],
                      )
                    : setChosen(key)
                }
              />
              <span>
                <b>{name}</b>
                <span className="meta">{meta}</span>
              </span>
            </label>
          );
        })}
      </div>
      {picked !== undefined && beside?.(picked)}
      {children}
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
