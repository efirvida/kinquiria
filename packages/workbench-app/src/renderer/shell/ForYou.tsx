import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { HREF } from "../route";
import { Icon } from "../ui/Icon";
import { useElapsedWords } from "../views/agent/WorkRows";
import { sessionWhen } from "../views/agent/when";
import type { ForYou, ForYouItem } from "./useForYou";

function Progress({ item }: { item: ForYouItem }) {
  if (item.progress === undefined) return null;
  const { label, percent } = item.progress;
  const kind = `progress${item.agent ? " is-agent" : ""}`;
  if (percent === undefined)
    return (
      <span className={`${kind} is-indet`} role="progressbar" aria-label={label}>
        <span />
      </span>
    );
  return (
    <span
      className={kind}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <span style={{ width: `${percent}%` }} />
    </span>
  );
}

/** What ended and was already on screen in an open list: it is no news the next time, also in another window. */
const SEEN = "workbench.for-you.seen";
const SEEN_KEPT = 100;
function seenBefore(): readonly string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function Row({ item, read, onClose }: { item: ForYouItem; read: boolean; onClose(): void }) {
  const { t } = useLingui();
  const { answer, cancel, open, since, progress } = item;
  const elapsed = useElapsedWords(since, progress !== undefined);
  const time =
    progress?.percent !== undefined
      ? `${progress.percent}%`
      : progress !== undefined
        ? elapsed
        : since === undefined
          ? ""
          : sessionWhen(new Date(since).toISOString());
  return (
    <li
      className={`nt item-bar${item.agent ? " is-agent-item" : ""}${item.failed ? " is-failed-item" : ""}${read ? " is-read" : ""}`}
    >
      <Icon name={item.icon} />
      <div>
        <div className="nt-top">
          {item.href === undefined ? (
            <p className="nt-title">{item.title}</p>
          ) : (
            <a
              className="nt-title"
              href={item.href}
              onClick={() => {
                open?.();
                onClose();
              }}
            >
              {item.title}
            </a>
          )}
          {time !== "" && <span className="nt-time">{time}</span>}
        </div>
        {item.meta !== undefined && <p className="nt-meta">{item.meta}</p>}
        <Progress item={item} />
        {answer !== undefined && (
          <div className="nt-foot">
            <button className="btn btn-sm" type="button" onClick={() => answer(true)}>
              <Trans>Allow</Trans>
            </button>
            <button className="btn btn-sm" type="button" onClick={() => answer(false)}>
              <Trans>Deny</Trans>
            </button>
          </div>
        )}
      </div>
      {cancel !== undefined && (
        <button
          className="btn btn-sm btn-ghost nt-trail"
          type="button"
          aria-label={t`Cancel ${item.title}`}
          onClick={cancel}
        >
          <Trans>Cancel</Trans>
        </button>
      )}
    </li>
  );
}

function Group({
  id,
  label,
  items,
  counted = false,
  live = "polite",
  read,
  onClose,
}: {
  id: string;
  label: ReactNode;
  items: readonly ForYouItem[];
  counted?: boolean;
  live?: "polite" | "off";
  read?: ReadonlySet<string>;
  onClose(): void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="nc-group" aria-labelledby={`g-${id}`}>
      <h3 className="nc-label" id={`g-${id}`}>
        {label}
        {counted && (
          <>
            {" "}
            <span className="count">{items.length}</span>
          </>
        )}
      </h3>
      <ul aria-live={live}>
        {items.map((item) => (
          <Row key={item.key} item={item} read={read?.has(item.key) === true} onClose={onClose} />
        ))}
      </ul>
    </section>
  );
}

/**
 * "For you" (docs/design/mockups/notifications.html, notify.js): the one list of what waits for the person, what runs and
 * what ended. The bell and the "2 running" of the status bar open the same list.
 */
export function ForYouList({ list, onClose }: { list: ForYou; onClose(focus?: boolean): void }) {
  const { t } = useLingui();
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const away = (event: MouseEvent) => {
      const target = event.target as Element;
      // The bell and the status bar's button close it themselves.
      if (!box.current?.contains(target) && !target.closest("[data-for-you]")) close.current(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current(true);
    };
    document.addEventListener("click", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", away);
      document.removeEventListener("keydown", key);
    };
  }, []);
  const [read] = useState(() => new Set(seenBefore()));
  useEffect(() => {
    if (list.earlier.length === 0) return;
    const seen = new Set([...seenBefore(), ...list.earlier.map(({ key }) => key)]);
    localStorage.setItem(SEEN, JSON.stringify([...seen].slice(-SEEN_KEPT)));
  }, [list.earlier]);
  const waiting = list.waiting;
  const running = list.running;
  const nothing = waiting + running + list.earlier.length === 0;
  const shut = () => onClose(false);
  return (
    <section
      ref={box}
      className="nc"
      id="nc"
      role="dialog"
      aria-modal="false"
      aria-labelledby="nc-title"
    >
      <div className="nc-head">
        <h2 id="nc-title">
          <Trans>For you</Trans>
        </h2>
        <a
          className="btn btn-ghost btn-icon btn-sm"
          href={HREF["settings-notifications"]}
          aria-label={t`Notification settings`}
          title={t`Notification settings`}
          onClick={shut}
        >
          <Icon name="settings" />
        </a>
      </div>
      <p className="sr-only" role="status">
        {t`${plural(waiting, { one: "# thing waits for you.", other: "# things wait for you." })} ${plural(running, { one: "# is running.", other: "# are running." })}`}
      </p>
      {list.problem !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {list.problem}
        </p>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: a scrolling region named for the keyboard, as the mockup draws it */}
      <div
        className="nc-body"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take the keyboard
        tabIndex={0}
        role="group"
        aria-label={t`What waits, what runs and what happened`}
      >
        {nothing && (
          <p className="empty">
            <Trans>Nothing waits for you and nothing is running.</Trans>
          </p>
        )}
        <Group
          id="ask"
          label={<Trans>The agent is waiting</Trans>}
          items={list.ask}
          counted
          onClose={shut}
        />
        <Group
          id="decide"
          label={<Trans>For you to decide</Trans>}
          items={list.decide}
          counted
          onClose={shut}
        />
        <Group
          id="run"
          label={<Trans>Working</Trans>}
          items={list.run}
          counted
          live="off"
          onClose={shut}
        />
        <Group
          id="earlier"
          label={<Trans>Earlier</Trans>}
          items={list.earlier}
          read={read}
          onClose={shut}
        />
      </div>
    </section>
  );
}

/** The bell of the title bar, with the number of things that wait. */
export function Bell({
  waiting,
  open,
  onToggle,
}: {
  waiting: number;
  open: boolean;
  onToggle(opener: HTMLElement): void;
}) {
  const { t } = useLingui();
  const label = t`For you: ${waiting} waiting`;
  return (
    <div className="bell">
      <button
        className="btn btn-ghost btn-icon"
        id="bell-button"
        data-for-you=""
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="nc"
        aria-label={label}
        title={label}
        onClick={(event) => onToggle(event.currentTarget)}
      >
        <Icon name="bell" />
      </button>
      {waiting > 0 && (
        <span className="bell-badge" aria-hidden="true">
          {waiting}
        </span>
      )}
    </div>
  );
}
