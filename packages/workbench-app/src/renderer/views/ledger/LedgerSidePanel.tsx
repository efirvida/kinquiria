// biome-ignore-all lint/a11y/noNoninteractiveElementToInteractiveRole: the mockup draws these lists as trees of rows
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { KeyboardEvent } from "react";
import { Fold } from "../../ui/Fold";
import { Icon, type IconName } from "../../ui/Icon";
import {
  type ClaimRow,
  filtered,
  NO_FILTERS,
  RECORD_KINDS,
  type RecordKind,
  type Records,
  type SavedView,
  VIEWS,
  type ViewId,
} from "./ledger-model";
import type { Problem } from "./problems-model";

/** The open problems that are kept, or those the agent proposes (problems.html). */
export type ProblemsShown = "kept" | "proposed";

/** What the list shows: a part of the claims, a view the person kept, or what the claims rest on. */
export type Shown =
  | { readonly part: ViewId }
  | { readonly saved: string }
  | { readonly records: RecordKind }
  | { readonly problems: ProblemsShown };

const PARTS: Record<ViewId, { icon: IconName; label: ReturnType<typeof msg> }> = {
  all: { icon: "list-checks", label: msg`All claims` },
  drafts: { icon: "pencil", label: msg`Drafts to accept` },
  unsettled: { icon: "circle-half", label: msg`Failed or inconclusive` },
  findings: { icon: "flag", label: msg`Open comments` },
};
const RESTS: Record<RecordKind, { icon: IconName; label: ReturnType<typeof msg> }> = {
  sources: { icon: "book-open", label: msg`Sources` },
  runs: { icon: "play", label: msg`Runs` },
  results: { icon: "image", label: msg`Results` },
};

interface Row {
  readonly key: string;
  readonly icon: IconName;
  readonly label: string;
  readonly count: number;
  readonly on: boolean;
  readonly shown: Shown;
}

function Tree({
  label,
  rows,
  onShow,
}: {
  label: string;
  rows: readonly Row[];
  onShow(shown: Shown): void;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>, at: number) => {
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Enter: at, " ": at }[event.key];
    const row = next === undefined ? undefined : rows[next];
    if (row === undefined) return;
    event.preventDefault();
    onShow(row.shown);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLElement>('[role="treeitem"]')
      [next as number]?.focus();
  };
  // One stop of Tab: the row that is shown, or the first of a list that is not.
  const stop = Math.max(
    0,
    rows.findIndex((row) => row.on),
  );
  return (
    <ul role="tree" className="tree" aria-label={label}>
      {rows.map((row, at) => (
        <li
          key={row.key}
          role="treeitem"
          className="tree-row"
          aria-selected={row.on}
          tabIndex={at === stop ? 0 : -1}
          onClick={() => onShow(row.shown)}
          onKeyDown={(event) => onKeyDown(event, at)}
        >
          <Icon name={row.icon} />
          <span className="label">{row.label}</span>
          <span className="trail">
            <span className="badge-count">{row.count}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The side panel of Claims (ledger.html): what to show, the views the person kept, and what the claims rest on. */
export function LedgerSidePanel({
  claims,
  records,
  views,
  problems,
  shown,
  onShow,
  onNew,
  onNewProblem,
}: {
  claims: readonly ClaimRow[];
  records: Records | undefined;
  views: readonly SavedView[];
  problems: readonly Problem[];
  shown: Shown;
  onShow(shown: Shown): void;
  onNew(): void;
  onNewProblem(): void;
}) {
  const { t, i18n } = useLingui();
  const rests = RECORD_KINDS.map((kind) => ({
    key: kind,
    icon: RESTS[kind].icon,
    label: i18n._(RESTS[kind].label),
    count: records?.[kind].length ?? 0,
    on: "records" in shown && shown.records === kind,
    shown: { records: kind },
  }));
  const total = rests.reduce((sum, { count }) => sum + count, 0);
  return (
    <aside className="sidepanel" aria-label={t`Claims side panel`}>
      <div className="panel-head">
        <h2 className="panel-title">{t`Claims`}</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={t`New claim`}
          title={t`New claim`}
          onClick={onNew}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="panel-body">
        <div className="panel-section">
          <Tree
            label={t`Claims to show`}
            onShow={onShow}
            rows={VIEWS.map((part) => ({
              key: part,
              icon: PARTS[part].icon,
              label: i18n._(PARTS[part].label),
              count: filtered(claims, { ...NO_FILTERS, view: part }).length,
              on: "part" in shown && shown.part === part,
              shown: { part },
            }))}
          />
        </div>
        <div className="panel-section">
          <div className="lg-sec lg-side">
            <h3>{t`Open problems`}</h3>
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label={t`New open problem`}
              title={t`New open problem`}
              onClick={onNewProblem}
            >
              <Icon name="plus" />
            </button>
          </div>
          <Tree
            label={t`Open problems to show`}
            onShow={onShow}
            rows={(["kept", "proposed"] as const).map((part) => ({
              key: part,
              icon: part === "kept" ? "circle-dot" : "sparkle",
              label: part === "kept" ? t`All problems` : t`Proposed by the agent`,
              count: problems.filter(({ proposed }) => proposed === (part === "proposed")).length,
              on: "problems" in shown && shown.problems === part,
              shown: { problems: part },
            }))}
          />
        </div>
        {views.length > 0 && (
          <Fold
            className="panel-section is-folded lg-group"
            label={t`Saved views`}
            end={<span className="count">{views.length}</span>}
          >
            <Tree
              label={t`Saved views`}
              onShow={onShow}
              rows={views.map(({ name, filters }) => ({
                key: name,
                icon: "bookmark",
                label: name,
                count: filtered(claims, filters).length,
                on: "saved" in shown && shown.saved === name,
                shown: { saved: name },
              }))}
            />
          </Fold>
        )}
        {total > 0 && (
          <Fold
            className="panel-section is-folded lg-group"
            label={t`What claims rest on`}
            opened={"records" in shown}
            end={<span className="count">{total}</span>}
          >
            <Tree label={t`What claims rest on`} onShow={onShow} rows={rests} />
          </Fold>
        )}
      </div>
    </aside>
  );
}
