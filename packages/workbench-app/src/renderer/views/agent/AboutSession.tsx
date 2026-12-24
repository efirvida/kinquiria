import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useId, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { listOf } from "../../i18n/list";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { useDismiss } from "../../ui/useDismiss";
import { splitLabel } from "./citation-words";
import { useThinkingWords } from "./ModelPick";
import { Remembers } from "./Remembers";
import type { GroundedSummary, Session } from "./types";
import { useModels } from "./useModels";

/**
 * "About this session" (agent.html `.pop`): where the agent looks and what it cannot reach, what it read, and which
 * model did what. In a session that answers only from the person's sources, the sources are ticked here.
 */
export function AboutSession({
  session,
  onScope,
}: {
  session: Session;
  onScope(libraries: string[], notes: boolean): void;
}) {
  const { t } = useLingui();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, anchor, close);
  return (
    <div className="pop-anchor" ref={anchor}>
      <button
        className="btn btn-sm pop-chip"
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <Trans>About this session</Trans>
        <Icon name="chevron-down" size="sm" />
      </button>
      {open && (
        <div className="pop" id={id} role="dialog" aria-label={t`About this session`}>
          {session.grounded === undefined ? (
            <LooksIn session={session} />
          ) : (
            <Scope grounded={session.grounded} onScope={onScope} />
          )}
          <Remembers />
          <Folds session={session} />
        </div>
      )}
    </div>
  );
}

/** Where the agent looks, and the places it cannot ask because they have no key. */
function LooksIn({ session }: { session: Session }) {
  const { t } = useLingui();
  const literature = session.kind === "literature";
  const places = useRequest("discover.providers", {});
  const asked = useRequest("discover.session", literature ? { sessionId: session.id } : null);
  const all = (places.data?.providers ?? []).filter(
    (place) => asked.data?.providers === undefined || asked.data.providers.includes(place.id),
  );
  const reached = listOf(
    all.filter((place) => place.keyState !== "missing").map((place) => place.name),
  );
  const missing = all.filter((place) => place.keyState === "missing").map((place) => place.name);
  const without = listOf(missing);
  return (
    <dl className="ab-dl">
      <dt>
        <Trans>Looks in</Trans>
      </dt>
      <dd>{literature ? reached : t`Your library first, then works online`}</dd>
      {missing.length > 0 && (
        <>
          <dt>
            <Trans>Missing</Trans>
          </dt>
          <dd>
            {missing.length === 1 ? t`${without}: it has no key` : t`${without}: they have no key`}
          </dd>
        </>
      )}
    </dl>
  );
}

function Scope({
  grounded,
  onScope,
}: {
  grounded: GroundedSummary;
  onScope(libraries: string[], notes: boolean): void;
}) {
  const { t } = useLingui();
  const toggle = (index: number) => {
    const next = grounded.items.map((item, at) => (at === index ? !item.selected : item.selected));
    onScope(
      grounded.items.flatMap((item, at) => (item.kind === "library" && next[at] ? [item.id] : [])),
      grounded.items.some((item, at) => item.kind === "notes" && next[at]),
    );
  };
  const { abstractOnly } = grounded;
  return (
    <>
      <h2>
        <Trans>Answers come only from these</Trans>
      </h2>
      <ul className="scope-list">
        {grounded.items.map((item, at) => (
          <li key={item.kind === "library" ? item.id : "notes"}>
            <label>
              <input type="checkbox" checked={item.selected} onChange={() => toggle(at)} />
              <span className="grow">{item.kind === "library" ? item.label : t`Your notes`}</span>
              <span className="muted tnum">
                {item.kind === "library" ? (
                  <Plural value={item.sources} one="# source" other="# sources" />
                ) : (
                  <Plural value={item.count} one="# note" other="# notes" />
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      {abstractOnly > 0 && (
        <p className="pop-sub">
          <Plural
            value={abstractOnly}
            one="# source has no full text. Only its abstract is searched, and the answer says so."
            other="# sources have no full text. Only their abstract is searched, and the answer says so."
          />
        </p>
      )}
    </>
  );
}

/** What it read and which model did what; a session that has done nothing has neither. */
function Folds({ session }: { session: Session }): ReactNode {
  const { t } = useLingui();
  const { id } = session;
  const about = useRequest("agent.session.about", { sessionId: id });
  useEvent("agent.state", (event) => {
    if (event.sessionId === id) about.reload();
  });
  const { nameOf } = useModels({});
  const thinks = useThinkingWords();
  const work = {
    conversation: t`Conversation`,
    searching: t`Search of the literature`,
    reading: t`Reading of sources`,
    analysis: t`Analysis`,
    writing: t`Writing`,
    reviewing: t`Review`,
    judging: t`Weighing of the reviews`,
  };
  const read = about.data?.read ?? [];
  const models = about.data?.models ?? [];
  const found = session.run?.found ?? 0;
  const items = read.length + found;
  const readAs = ({ kind, cited }: (typeof read)[number]) => {
    if (kind === "note") return cited ? t`note, cited` : t`note, not cited`;
    if (kind === "claim") return cited ? t`claim, cited` : t`claim, not cited`;
    return cited ? t`cited` : t`read, not cited`;
  };
  return (
    <>
      {(read.length > 0 || found > 0) && (
        <Fold
          label={t`What it read`}
          end={
            <span className="meta">
              {read.length > 0 && session.grounded !== undefined ? (
                <Plural value={read.length} one="# passage" other="# passages" />
              ) : (
                <Plural value={items} one="# item" other="# items" />
              )}
            </span>
          }
        >
          <ul className="ab-list">
            {read.map((one) => {
              const { title, where } = splitLabel(one.label);
              return (
                <li key={one.label}>
                  <span className="grow">
                    <b>{title}</b>
                    {where !== "" && `, ${where}`}
                  </span>
                  <span className="meta">{readAs(one)}</span>
                </li>
              );
            })}
            {found > 0 && (
              <li>
                <span className="grow">
                  <b>
                    <Plural value={found} one="# result" other="# results" />
                  </b>
                </span>
                <span className="meta">
                  <Trans>titles and abstracts</Trans>
                </span>
              </li>
            )}
          </ul>
        </Fold>
      )}
      {models.length > 0 && (
        <Fold label={t`Which model did what`} end={<span className="meta">{models.length}</span>}>
          <ul className="ab-list">
            {models.map((one) => {
              const how = one.thinking === undefined ? "" : thinks(one.thinking);
              const name = nameOf(one.model);
              return (
                <li key={`${one.work} ${one.model} ${one.thinking}`}>
                  {work[one.work]}
                  <span className="meta">{how === "" ? name : t`${name}, thinks ${how}`}</span>
                </li>
              );
            })}
          </ul>
        </Fold>
      )}
    </>
  );
}
