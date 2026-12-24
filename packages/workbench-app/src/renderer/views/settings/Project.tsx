import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goFile, HREF } from "../../route";
import { ChangedOutside } from "../../ui/ChangedOutside";
import { LineDiff } from "../../ui/Diff";
import { changeRows } from "../../ui/diff-rows";
import { Icon } from "../../ui/Icon";
import { Advanced, Block, PageHead, Row, Say, Subject } from "./page";
import { useWork } from "./useWork";

type View = Methods["project.descriptor.get"]["result"];
type Place = Pick<Methods["project.descriptor.set"]["params"], "field" | "library">;

const textAt = (view: View, { field, library }: Place): string =>
  field === "library" ? (view.libraries.find(({ id }) => id === library)?.text ?? "") : view[field];

/**
 * One text of `project.yaml`. It is saved when the person leaves it, over the text they had read: when the file has another
 * one by then, nothing is written and they choose between the two.
 */
function ProjectText({
  view,
  place,
  label,
  note,
  lines,
  required = false,
  onView,
}: {
  view: View;
  place: Place;
  label: string;
  note?: ReactNode;
  /** How many lines are drawn; without it the text is one line, beside its name. */
  lines?: number;
  required?: boolean;
  onView(view: View): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const stored = textAt(view, place);
  /** What is being written, and the text it began from. */
  const [draft, setDraft] = useState<{ text: string; was: string }>();
  const [theirs, setTheirs] = useState<string>();
  const [saved, setSaved] = useState(false);
  const { busy, problem, run } = useWork();
  const text = draft?.text ?? stored;
  const empty = required && text.trim() === "";
  const save = (was: string) =>
    void run(async () => {
      if (empty) throw new Error(t`A project needs a title. It was not saved.`);
      const answer = await bridge.request("project.descriptor.set", { ...place, was, text });
      const now = textAt(answer.now, place);
      if (answer.saved || now === text.trim()) {
        // What was typed while this was saved is still to be saved, over what the file has now.
        setDraft((typed) =>
          typed === undefined || typed.text === text ? undefined : { text: typed.text, was: now },
        );
        setTheirs(undefined);
        setSaved(true);
      } else setTheirs(now);
      onView(answer.now);
    });
  const leave = () => {
    if (draft === undefined || theirs !== undefined || busy) return;
    if (draft.text === draft.was) setDraft(undefined);
    else save(draft.was);
  };
  const common = {
    id,
    value: text,
    "aria-invalid": empty,
    onChange: (event: { target: { value: string } }) => {
      setSaved(false);
      setDraft({ text: event.target.value, was: draft?.was ?? stored });
    },
    onBlur: leave,
  };
  const said = (
    <>
      <Say bad>{problem}</Say>
      <Say>{saved ? t`Saved.` : ""}</Say>
    </>
  );
  const question = theirs !== undefined && (
    <ChangedOutside
      title={t`This text was changed in the file while you were writing`}
      body={t`Nothing was saved. What the file has now is marked −, and yours +.`}
      busy={busy}
      onMine={() => save(theirs)}
      onOther={() => {
        setDraft(undefined);
        setTheirs(undefined);
      }}
    >
      <LineDiff rows={changeRows(theirs, text.trim())} label={t`What differs`} />
    </ChangedOutside>
  );
  if (lines === undefined)
    return (
      <>
        <Row label={label} labelFor={id} note={note} below={said}>
          <input
            className="input"
            type="text"
            autoComplete="off"
            {...common}
            onKeyDown={(event) => {
              if (event.key === "Enter") leave();
            }}
          />
        </Row>
        {question}
      </>
    );
  return (
    <>
      <div className="set-row is-text">
        <div>
          <p className="row-title">
            <label htmlFor={id}>{label}</label>
          </p>
          {note !== undefined && <p className="meta">{note}</p>}
        </div>
        <textarea className="textarea" rows={lines} {...common} />
        {said}
      </div>
      {question}
    </>
  );
}

/** Settings › About the project (settings-project.html): what `project.yaml` tells the agent, for a person to write (ADR-0025). */
export function Project() {
  const { t } = useLingui();
  const request = useRequest("project.descriptor.get", {});
  const [answered, setAnswered] = useState<View>();
  // The last answer is the one to draw, whether it came from reading or from saving.
  useEffect(() => setAnswered(request.data), [request.data]);
  useEvent("files.changed", request.reload);
  // The folder of the file is not watched: who edited it in another window comes back to this one.
  useEffect(() => {
    window.addEventListener("focus", request.reload);
    return () => window.removeEventListener("focus", request.reload);
  }, [request.reload]);
  const view = answered ?? request.data;
  const head = (
    <PageHead title={t`About the project`}>
      <Trans>
        What the agent knows of your project before you ask. It reads it when a conversation starts,
        and again when it changes.
      </Trans>
    </PageHead>
  );
  if (view === undefined)
    return (
      <>
        {head}
        <Say bad>{request.error}</Say>
      </>
    );
  if (view.problem !== undefined)
    return (
      <>
        {head}
        <div className="callout" role="alert">
          <Icon name="alert" />
          <div className="grow">
            <p>
              <strong>
                <Trans>
                  The file of the project cannot be read, so nothing here can be changed.
                </Trans>
              </strong>
            </p>
            <p className="meta">
              <span className="mono">{view.path}</span>: {view.problem}
            </p>
          </div>
          <button className="btn btn-sm" type="button" onClick={() => goFile(view.path)}>
            <Trans>Open the file</Trans>
          </button>
        </div>
      </>
    );
  const common = { view, onView: setAnswered };
  return (
    <>
      {head}
      <div className="callout" role="status" hidden={!view.cut}>
        <Icon name="info" />
        <p className="grow">
          <Trans>
            This is more than the agent gets at the start of a conversation. It looks for the rest
            when it needs it: write first what matters most, or make it shorter.
          </Trans>
        </p>
      </div>
      <Block id="about" title={t`The project`}>
        <div className="card rows">
          <ProjectText
            {...common}
            place={{ field: "title" }}
            label={t`Title`}
            note={<Trans>Its folder keeps its own name.</Trans>}
            required
          />
          <ProjectText
            {...common}
            place={{ field: "description" }}
            label={t`What it is about`}
            note={<Trans>The question, what you study and what you want to deliver.</Trans>}
            lines={4}
          />
        </div>
      </Block>
      <Block id="rules" title={t`Rules for the agent`}>
        <div className="card rows">
          <ProjectText
            {...common}
            place={{ field: "notes" }}
            label={t`What it must always respect`}
            note={<Trans>One on each line: units, names of samples, what must not be mixed.</Trans>}
            lines={4}
          />
        </div>
      </Block>
      <Block
        id="libraries"
        title={t`What each library is for`}
        note={<Trans>So that the agent looks first in the right one.</Trans>}
        action={
          <a className="btn btn-sm" href={HREF.manage}>
            <Trans>Choose the libraries</Trans>
          </a>
        }
      >
        {view.libraries.length > 0 ? (
          <div className="card rows">
            {view.libraries.map(({ id, name }) => (
              <ProjectText
                key={id}
                {...common}
                place={{ field: "library", library: id }}
                label={name}
              />
            ))}
          </div>
        ) : (
          <p className="meta set-empty">
            <Trans>This project has not chosen its libraries.</Trans>
          </p>
        )}
      </Block>
      <Advanced page="project" hint={t`Field, languages, citation style`}>
        <Subject id="details" label={t`Field, languages, citation style`}>
          <div className="card rows">
            <ProjectText {...common} place={{ field: "field" }} label={t`Field`} />
            <ProjectText
              {...common}
              place={{ field: "languages" }}
              label={t`Languages`}
              note={<Trans>The ones you read and write, with commas between them.</Trans>}
            />
            <ProjectText {...common} place={{ field: "citationStyle" }} label={t`Citation style`} />
          </div>
          <p className="meta">
            <Trans>
              All of this is in <span className="mono">{view.path}</span>, which you can also edit
              by hand.
            </Trans>
          </p>
        </Subject>
      </Advanced>
    </>
  );
}
