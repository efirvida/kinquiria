import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useCallback, useEffect, useRef, useState } from "react";
import { useBridge } from "../bridge/bridge";
import { desktop, isDesktop } from "../bridge/native";
import { PRODUCT_NAME } from "../product";
import { Icon } from "../ui/Icon";
import { channelsOf, type NoticeKind } from "./announce";
import { isOnScreen } from "./on-screen";
import { listen } from "./say";
import type { ForYou, ForYouItem } from "./useForYou";

/** How long a message stays when nothing went wrong and nothing waits. */
const STAYS_MS = 8000;

interface Notice
  extends Pick<
    ForYouItem,
    "id" | "title" | "meta" | "href" | "seenAt" | "open" | "agent" | "icon"
  > {
  key: string;
  kind: NoticeKind;
  /** The agent is stopped until it is answered, or something went wrong: only the person closes it. */
  stays: boolean;
}

/**
 * The person is looking at it: the question, the conversation that ended, or the page where the work that ended, or what
 * waits to be decided, is seen.
 */
const isSeen = ({ key, id = key, kind, stays, href, seenAt = href }: Notice): boolean =>
  document.hasFocus() &&
  (isOnScreen(id) ||
    ((kind === "app_done" || (kind === "needs_you" && !stays)) &&
      seenAt !== undefined &&
      window.location.hash.startsWith(seenAt)));

function Toast({ notice, onClose }: { notice: Notice; onClose(): void }) {
  const { t } = useLingui();
  const { kind, title, meta, href, open, agent, icon, stays } = notice;
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (stays) return;
    const timer = setTimeout(() => close.current(), STAYS_MS);
    return () => clearTimeout(timer);
  }, [stays]);
  return (
    <div
      className={`toast item-bar${kind === "failed" ? " is-failed-item" : agent ? " is-agent-item" : ""}`}
      role={kind === "failed" ? "alert" : "status"}
    >
      <Icon name={kind === "failed" ? "alert" : kind === "needs_you" ? icon : "check-circle"} />
      <div className="toast-main">
        <p className="toast-title">{title}</p>
        {meta !== undefined && <p className="meta">{meta}</p>}
      </div>
      <div className="toast-side">
        {href !== undefined && (
          <a
            className="btn btn-sm"
            href={href}
            onClick={() => {
              open?.();
              onClose();
            }}
          >
            <Trans>Open</Trans>
          </a>
        )}
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={t`Dismiss toast`}
          title={t`Dismiss`}
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </div>
      {!stays && (
        <span className="toast-timer" aria-hidden="true">
          <span style={{ animationDuration: `${STAYS_MS}ms` }} />
        </span>
      )}
    </div>
  );
}

/** Says a change of "For you" as Settings › Notifications asks: in the window, on the desktop, with a sound. */
export function Toasts({ list }: { list: ForYou }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [shown, setShown] = useState<readonly Notice[]>([]);
  const said = useRef<Set<string>>(undefined);
  const since = useRef(new Map<string, number>());
  const tell = useCallback(
    async (notices: readonly Notice[], settings?: Methods["settings.get"]["result"]) => {
      const { values } = settings ?? (await bridge.request("settings.get", { scope: "project" }));
      const now = new Date();
      for (const notice of notices) {
        const to = channelsOf(notice.kind, values, now, document.hasFocus());
        if (to.toast && !isSeen(notice)) setShown((all) => [...all.slice(-2), notice]);
        if ((to.native || to.sound) && isDesktop())
          void desktop(bridge).request("shell.notify", {
            ...(to.native ? { title: notice.title, body: notice.meta ?? PRODUCT_NAME } : {}),
            sound: to.sound,
          });
      }
    },
    [bridge],
  );
  const news: Notice[] = [
    ...list.ask.map((item) => ({ ...item, kind: "needs_you" as const, stays: true })),
    // It waits in For you for as long as it takes: the message only says that it came.
    ...list.decide.map((item) => ({ ...item, kind: "needs_you" as const, stays: false })),
    ...list.ended.flatMap((item) =>
      item.kind === undefined ? [] : [{ ...item, kind: item.kind, stays: item.kind === "failed" }],
    ),
  ];
  const latest = useRef(news);
  latest.current = news;
  const { ready, before } = list;
  const keys = news.map(({ key, kind }) => `${kind} ${key}`).join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new key is the news; the items are read from `latest`.
  useEffect(() => {
    if (!ready) return;
    const id = (notice: Notice) => `${notice.kind} ${notice.key}`;
    // What was there when the project was opened is no news.
    const known = said.current;
    said.current = new Set([...(known ?? []), ...latest.current.map(id)]);
    // Nor is what had ended by then, also when it is known late: the sessions come when the agent is connected.
    const fresh =
      known && latest.current.filter((notice) => !known.has(id(notice)) && !before.has(notice.key));
    if (fresh && fresh.length > 0) void tell(fresh).catch(() => {});
    // An answered question leaves with its message.
    const now = new Set(latest.current.map(id));
    setShown((all) => {
      const left = all.filter((one) => one.kind !== "needs_you" || now.has(id(one)));
      return left.length === all.length ? all : left;
    });
  }, [ready, before, keys, tell]);

  // What the person asked for and failed is said whatever they chose for notices: nothing else says it.
  useEffect(
    () =>
      listen((said) =>
        setShown((all) => [
          ...all.slice(-2),
          { ...said, key: said.title, kind: "failed", stays: true, agent: false, icon: "alert" },
        ]),
      ),
    [],
  );

  // Who goes to the page a message is about has read it.
  useEffect(() => {
    const arrived = () => setShown((all) => all.filter((one) => !isSeen(one)));
    window.addEventListener("hashchange", arrived);
    return () => window.removeEventListener("hashchange", arrived);
  }, []);

  // Work of the agent that takes long: said once, and never stopped.
  const working = list.run.filter(({ agent }) => agent);
  const current = useRef(working);
  current.current = working;
  useEffect(() => {
    const look = setInterval(() => {
      const now = Date.now();
      const running = new Set(current.current.map(({ key }) => key));
      for (const key of since.current.keys()) if (!running.has(key)) since.current.delete(key);
      const waiting = current.current.filter((item) => {
        if (!since.current.has(item.key)) since.current.set(item.key, now);
        return since.current.get(item.key) !== Number.POSITIVE_INFINITY;
      });
      if (waiting.length === 0) return;
      void bridge.request("settings.get", { scope: "project" }).then(
        (settings) => {
          const { values } = settings;
          if (values["notifications.longTask"]?.value !== true) return;
          const limit = Number(values["notifications.longTaskMinutes"]?.value ?? 10) * 60_000;
          const late = waiting.filter(({ key }) => now - (since.current.get(key) ?? now) >= limit);
          for (const { key } of late) since.current.set(key, Number.POSITIVE_INFINITY);
          if (late.length > 0)
            return tell(
              late.map((item) => ({
                ...item,
                key: `long ${item.key}`,
                kind: "agent_done" as const,
                stays: false,
                meta: t`The agent is still working.`,
              })),
              settings,
            );
        },
        () => {},
      );
    }, 15_000);
    return () => clearInterval(look);
  }, [bridge, tell, t]);

  if (shown.length === 0) return null;
  return (
    <div className="toasts">
      {shown.map((notice) => (
        <Toast
          key={`${notice.kind} ${notice.key}`}
          notice={notice}
          onClose={() => setShown((all) => all.filter((one) => one !== notice))}
        />
      ))}
    </div>
  );
}
