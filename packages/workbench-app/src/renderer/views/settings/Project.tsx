import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ComponentProps, useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { goFile, HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Advanced, Block, PageHead, Say, Subject } from "./page";
import { SavedText } from "./SavedText";
import { Voice } from "./Voice";

type View = Methods["project.descriptor.get"]["result"];
type Place = Pick<Methods["project.descriptor.set"]["params"], "field" | "library">;

const textAt = (view: View, { field, library }: Place): string =>
  field === "library" ? (view.libraries.find(({ id }) => id === library)?.text ?? "") : view[field];

/** One text of `project.yaml`. */
function ProjectText({
  view,
  place,
  onView,
  ...text
}: Omit<ComponentProps<typeof SavedText>, "stored" | "write"> & {
  view: View;
  place: Place;
  onView(view: View): void;
}) {
  const bridge = useBridge();
  return (
    <SavedText
      {...text}
      stored={textAt(view, place)}
      write={async (text, was) => {
        const answer = await bridge.request("project.descriptor.set", { ...place, was, text });
        onView(answer.now);
        return { saved: answer.saved, now: textAt(answer.now, place) };
      }}
    />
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
            refusal={t`A project needs a title. It was not saved.`}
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
      <Voice />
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
