import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { SetupItem } from "../../setup/SetupItem";
import { useSetup } from "../../setup/useSetup";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { relativeTime } from "../../ui/relativeTime";
import { More, Say, SetDialog, Subject } from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

type Kept = Extract<
  Methods["agent.memory.list"]["result"],
  { available: "yes" }
>["memories"][number];
/** The reminders drawn before the person asks for all. */
const FIRST = 5;
const TITLE_MAX = 120;
const TEXT_MAX = 2000;

/** How a reminder was before each change, folded; nothing when it never changed. */
function EarlierVersions({ id }: { id: number }) {
  const { t } = useLingui();
  const versions = useRequest("agent.memory.versions", { id }).data?.versions ?? [];
  if (versions.length === 0) return null;
  return (
    <Fold label={t`Earlier versions`} end={<span className="meta">{versions.length}</span>}>
      <ul className="mem-versions">
        {versions.map(({ text, until }, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the versions of a reminder never move.
          <li key={at}>
            <p className="meta">{relativeTime(until)}</p>
            <p>{text}</p>
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** A reminder, to correct it; without one, a new one of the person. */
function Reminder({
  kept,
  onSave,
  onClose,
  busy,
  problem,
}: {
  kept?: Kept | undefined;
  onSave(title: string, text: string): void;
  onClose(): void;
  busy: boolean;
  problem: string | undefined;
}) {
  const { t } = useLingui();
  const [title, setTitle] = useState(kept?.title ?? "");
  const [text, setText] = useState(kept?.text ?? "");
  const empty = title.trim() === "" || (kept !== undefined && text.trim() === "");
  const id = kept === undefined ? "rem" : "mem";
  return (
    <SetDialog
      id={kept === undefined ? "dlg-remind" : "dlg-memory"}
      title={
        kept === undefined ? (
          <Trans>Add a reminder</Trans>
        ) : (
          <Trans>Edit what the agent remembers</Trans>
        )
      }
      onClose={onClose}
    >
      <label className="field-label" htmlFor={`${id}-title`}>
        <Trans>Reminder</Trans>
      </label>
      <input
        className="input"
        id={`${id}-title`}
        type="text"
        placeholder={kept === undefined ? t`Stresses are always in MPa` : undefined}
        data-autofocus=""
        maxLength={TITLE_MAX}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <label className="field-label" htmlFor={`${id}-text`}>
        {kept === undefined ? <Trans>In full (optional)</Trans> : <Trans>In full</Trans>}
      </label>
      <textarea
        className="textarea"
        id={`${id}-text`}
        rows={4}
        maxLength={TEXT_MAX}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {kept !== undefined && <EarlierVersions id={kept.id} />}
      <Say bad>{problem}</Say>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Cancel</Trans>
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={busy || empty}
          onClick={() => onSave(title, text)}
        >
          {kept === undefined ? <Trans>Add</Trans> : <Trans>Save</Trans>}
        </button>
      </div>
    </SetDialog>
  );
}

/** Settings › Agent and models › Advanced: what the agent remembers of this project (settings-models.html #memory, ADR-0024). */
export function Memory() {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const { scope, closed } = useSettings();
  const list = useRequest("agent.memory.list", closed ? null : {});
  const setup = useSetup();
  useEvent("agent.memory.changed", list.reload);
  const { busy, problem, run } = useWork();
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const [edited, setEdited] = useState<Kept | "new">();
  const [forgetting, setForgetting] = useState(false);
  const [tried, setTried] = useState(false);
  const answer = list.data;
  const kept = answer?.available === "yes" ? answer.memories : [];
  const count = kept.length;
  const missing = answer?.available === "no" && answer.reason === "missing";
  const words = query.trim().toLocaleLowerCase(i18n.locale);
  const found =
    words === ""
      ? kept
      : kept.filter(({ title, text }) =>
          `${title}\n${text}`.toLocaleLowerCase(i18n.locale).includes(words),
        );
  const shown = all || words !== "" ? found : found.slice(0, FIRST);
  const forget = (ids: readonly number[]) =>
    run(() => bridge.request("agent.memory.delete", { ids })).then(list.reload);
  const add = (
    <button className="btn btn-sm" type="button" onClick={() => setEdited("new")}>
      <Icon name="plus" />
      <Trans>Add a reminder…</Trans>
    </button>
  );
  return (
    <Subject
      id="memory"
      label={t`What the agent remembers`}
      hint={
        scope !== "project" || answer?.available !== "yes"
          ? undefined
          : count === 0
            ? t`nothing yet`
            : t`${count} about this project`
      }
    >
      {scope !== "project" ? (
        <p className="meta">
          <Trans>
            Memory belongs to one project. Choose <em>This project</em> to see it.
          </Trans>
        </p>
      ) : (
        <>
          <p className="meta">
            <Trans>
              Short reminders the agent keeps between sessions of this project. They are never used
              as evidence. What you write yourself is told to it at the start of every session.
            </Trans>
          </p>
          {missing && setup.found.data !== undefined && (
            <ul className="rows card" aria-label={t`Memory of the agent`}>
              <SetupItem id="memory" on={setup.found.data} setup={setup} />
            </ul>
          )}
          {answer?.available === "no" && !missing && (
            <div className="gap memory-off" role="status">
              <Icon name="alert" />
              <p>
                {answer.reason === "not_running" ? (
                  <Trans>
                    Memory is not available: its program, Engram, is not running. The agent works,
                    but does not remember earlier sessions.
                  </Trans>
                ) : (
                  <Trans>
                    Memory is not available: the file that describes this project cannot be read.
                    The agent works, but does not remember earlier sessions.
                  </Trans>
                )}{" "}
                <button
                  className="btn btn-sm"
                  type="button"
                  disabled={list.loading}
                  onClick={() => {
                    setTried(true);
                    list.reload();
                  }}
                >
                  <Trans>Try again</Trans>
                </button>
                {tried && !list.loading && (
                  <span className="say">
                    {" "}
                    <Trans>Tried now: it is still not available.</Trans>
                  </span>
                )}
              </p>
            </div>
          )}
          <Say bad>{edited === undefined ? (problem ?? list.error) : undefined}</Say>
          {answer?.available === "yes" &&
            (count === 0 ? (
              <>
                <p className="meta set-empty" role="status">
                  <Trans>
                    Nothing yet. The agent keeps here what you would not want to repeat.
                  </Trans>
                </p>
                <div className="adv-foot">{add}</div>
              </>
            ) : (
              <>
                <div className="field mem-find">
                  <Icon name="search" />
                  <input
                    className="input"
                    type="search"
                    aria-label={t`Search what the agent remembers`}
                    placeholder={t`Search`}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                {shown.length === 0 ? (
                  <p className="meta" role="status">
                    <Trans>Nothing it remembers has those words.</Trans>
                  </p>
                ) : (
                  <ul className="rows card" aria-label={t`What the agent remembers`}>
                    {shown.map((one) => {
                      const when = relativeTime(one.updatedAt);
                      const by = one.replacedBy;
                      return (
                        <li key={one.id}>
                          <div className="grow">
                            <p className="row-title">{one.title}</p>
                            <p className="meta">
                              {one.byYou ? (
                                <Trans>Written by you, {when}</Trans>
                              ) : one.ofSession ? (
                                <Trans>What a session came to, {when}</Trans>
                              ) : (
                                when
                              )}
                              {by !== undefined && <Trans>. Replaced by “{by}”</Trans>}
                            </p>
                          </div>
                          <div className="acts">
                            <More
                              name={one.title}
                              rows={() => [
                                { label: t`Edit…`, icon: "pencil", run: () => setEdited(one) },
                                {
                                  label: t`Delete`,
                                  icon: "trash",
                                  run: () => void forget([one.id]),
                                },
                              ]}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div className="adv-foot">
                  {add}
                  {shown.length < found.length && (
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => setAll(true)}
                    >
                      <Trans>Show all {count}</Trans>
                    </button>
                  )}
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    disabled={busy}
                    onClick={() => setForgetting(true)}
                  >
                    <Trans>Delete all…</Trans>
                  </button>
                </div>
              </>
            ))}
        </>
      )}
      {edited !== undefined && (
        <Reminder
          kept={edited === "new" ? undefined : edited}
          busy={busy}
          problem={problem}
          onClose={() => setEdited(undefined)}
          onSave={(title, text) =>
            void run(async () => {
              if (edited === "new") await bridge.request("agent.memory.add", { title, text });
              else await bridge.request("agent.memory.edit", { id: edited.id, title, text });
              setEdited(undefined);
              list.reload();
            })
          }
        />
      )}
      {forgetting && (
        <SetDialog
          id="dlg-forget"
          title={<Trans>Delete everything the agent remembers?</Trans>}
          alert
          onClose={() => setForgetting(false)}
        >
          <p className="dlg-text">
            <Plural
              value={count}
              one="The reminder about this project is deleted. Your notes, claims and sessions stay."
              other="The # reminders about this project are deleted. Your notes, claims and sessions stay."
            />
          </p>
          <div className="dialog-actions">
            <button
              className="btn"
              type="button"
              data-autofocus=""
              onClick={() => setForgetting(false)}
            >
              <Trans>Cancel</Trans>
            </button>
            <button
              className="btn btn-danger"
              type="button"
              disabled={busy}
              onClick={() => void forget(kept.map(({ id }) => id)).then(() => setForgetting(false))}
            >
              <Plural value={count} one="Delete # reminder" other="Delete # reminders" />
            </button>
          </div>
        </SetDialog>
      )}
    </Subject>
  );
}
