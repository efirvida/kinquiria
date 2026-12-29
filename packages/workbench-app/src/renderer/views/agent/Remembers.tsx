import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { HREF, noteHref } from "../../route";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";

/** The reminders the popover draws; Settings has them all. */
const FIRST = 5;

/** What the agent remembers of the project, in "About this session" (agent.html): or that it cannot remember now. */
export function Remembers() {
  const { t } = useLingui();
  const bridge = useBridge();
  const memory = useRequest("agent.memory.list", {}).data;
  const [notes, setNotes] = useState<ReadonlyMap<number, string>>(new Map());
  const [problem, setProblem] = useState<string>();
  if (memory === undefined) return null;
  if (memory.available === "no" && memory.reason === "missing")
    return (
      <p className="gap ab-gap">
        <Icon name="alert" />
        <span>
          <Trans>
            <b>It does not remember earlier sessions.</b> For that it needs a small program.
          </Trans>{" "}
          <a className="ab-link" href={`${HREF["settings-models"]}/memory`}>
            <Trans>See it in Settings</Trans>
          </a>
        </span>
      </p>
    );
  if (memory.available === "no")
    return (
      <p className="gap ab-gap">
        <Icon name="alert" />
        <span>
          <Trans>
            <b>It cannot remember right now.</b> Its memory did not open. It works, and keeps
            nothing for the next session.
          </Trans>
        </span>
      </p>
    );
  // What a later one replaced is in Settings, with its reason.
  const held = memory.memories.filter(({ replacedBy }) => replacedBy === undefined);
  if (held.length === 0) return null;
  const makeNote = async (id: number) => {
    setProblem(undefined);
    try {
      const { path } = await bridge.request("agent.memory.note", { id });
      setNotes((made) => new Map(made).set(id, path));
    } catch (error) {
      setProblem(messageOf(error));
    }
  };
  return (
    <Fold label={t`What it remembers`} end={<span className="meta">{held.length}</span>}>
      <ul className="ab-list">
        {held.slice(0, FIRST).map(({ id, title }) => {
          const path = notes.get(id);
          return (
            <li key={id}>
              <span className="grow">{title}</span>
              {path === undefined ? (
                <button
                  className="btn btn-sm"
                  type="button"
                  aria-label={t`Make a note: ${title}`}
                  onClick={() => void makeNote(id)}
                >
                  <Trans>Make a note</Trans>
                </button>
              ) : (
                <a className="ab-link" href={noteHref(path)}>
                  <Trans>Open the note</Trans>
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {problem !== undefined && (
        <p className="warn-line" role="alert">
          {problem}
        </p>
      )}
      <a className="ab-link" href={`${HREF["settings-models"]}/memory`}>
        <Trans>Edit or forget in Settings</Trans>
      </a>
    </Fold>
  );
}
