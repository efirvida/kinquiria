// biome-ignore-all lint/a11y: the mockup draws the list with ARIA roles on generic elements, and the parity gate pins that markup

import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { messageOf, useEvent, useRequest } from "../../bridge/bridge";
import { go, HREF } from "../../route";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import { rowTo } from "../../ui/roving";
import { Tabs } from "../../ui/Tabs";
import { PlaceAgent } from "../agent/PlaceAgent";
import { usePlaceAsks } from "../analysis/far/PlaceButton";
import type { FarFolders } from "../analysis/far/useFarFolders";
import { AddComputer } from "./ComputerDialogs";
import { ComputerPage } from "./ComputerPage";
import { FarJobCard } from "./FarJob";
import { QueuedJobCard } from "./QueuedJob";
import { isActive } from "./words";

/** The other computers where a job can run, inside Analysis (computers.html): the list, the chosen one, and the chosen job in the dock. */
export function ComputersShell({ far }: { far: FarFolders }) {
  useDockDefault(380);
  const { t } = useLingui();
  const list = useRequest("computers.list", {});
  const [picked, setPicked] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [job, setJob] = useState<string>();
  const [panel, setPanel] = useState<"agent" | "job">("job");
  const [failure, setFailure] = useState<string>();
  const rows = useRef<HTMLUListElement>(null);
  const place = usePlaceAsks(far, () => go("notebook"));
  const computers = list.data?.computers ?? [];
  const chosen = computers.find(({ computer }) => computer.name === picked) ?? computers[0];
  const name = chosen?.computer.name;
  const read = useRequest("computers.read", name === undefined ? null : { name });
  const { reload } = list;
  const { reload: again } = read;
  useEvent("computers.changed", () => {
    reload();
    again();
  });
  // The times go on by themselves, and what is old is asked again while the page is looked at.
  useEffect(() => {
    const timer = setInterval(again, 30_000);
    return () => clearInterval(timer);
  }, [again]);
  const about = read.data?.computer.name === name ? read.data : undefined;
  const jobs = about?.jobs ?? [];
  // The others of the account are named by their number: no job of this project is.
  const other = [...(about?.others ?? []), ...(about?.past ?? [])].find(({ id }) => id === job);
  const shown =
    other === undefined
      ? (jobs.find(({ id }) => id === job) ?? jobs.find(isActive) ?? jobs[0])
      : undefined;
  const choose = (to: string) => {
    setPicked(to);
    setJob(undefined);
  };
  const onKeyDown = (event: KeyboardEvent, at: number) => {
    const row = rowTo(event.key, at, computers.length);
    const to = row === undefined ? undefined : computers[row];
    if (row === undefined || to === undefined) return;
    event.preventDefault();
    choose(to.computer.name);
    (rows.current?.children[row] as HTMLElement | undefined)?.focus();
  };
  const add = (
    <button
      className="btn btn-ghost btn-icon btn-sm"
      type="button"
      aria-label={t`Add a computer`}
      title={t`Add a computer`}
      onClick={() => setAdding(true)}
    >
      <Icon name="plus" />
    </button>
  );
  return (
    <>
      <aside className="sidepanel" aria-label={t`Computers side panel`}>
        <div className="panel-head">
          <a
            className="btn btn-ghost btn-icon btn-sm"
            href={HREF.notebook}
            aria-label={t`Back to Analysis`}
            title={t`Back to Analysis`}
          >
            <Icon name="arrow-left" />
          </a>
          <h2 className="panel-title">
            <Trans>Computers</Trans>
          </h2>
          {add}
        </div>
        <div className="panel-body">
          {computers.length > 0 && (
            <ul className="env-list" role="listbox" aria-label={t`Computers`} ref={rows}>
              {computers.map(({ computer, running, waiting }, at) => (
                <li
                  key={computer.name}
                  className="env-row"
                  role="option"
                  aria-selected={computer.name === name}
                  tabIndex={computer.name === name ? 0 : -1}
                  onClick={() => choose(computer.name)}
                  onKeyDown={(event) => onKeyDown(event, at)}
                >
                  <span className="env-main">
                    <span className="env-name">{computer.name}</span>
                    <span className="env-desc">
                      {[
                        { colab: t`With your Google account`, ssh: t`No queue`, slurm: "Slurm" }[
                          computer.kind
                        ],
                        ...(running === 0
                          ? []
                          : [plural(running, { one: "# running", other: "# running" })]),
                        ...(waiting === 0
                          ? []
                          : [plural(waiting, { one: "# waiting", other: "# waiting" })]),
                      ].join(", ")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="env-foot meta">
            <Trans>
              Work that needs more than this computer can run on another. Open a folder there, or
              send it one job; it goes on there with this one off.
            </Trans>
          </p>
        </div>
      </aside>
      <main
        className={`main an-main${list.data !== undefined && name === undefined ? " is-alone" : ""}`}
        aria-label={name === undefined ? t`Computers` : t`Computer ${name}`}
      >
        {about !== undefined ? (
          <ComputerPage
            key={name}
            about={about}
            services={list.data?.services ?? []}
            stays={list.data?.stays === true}
            chosen={other?.id ?? shown?.id}
            onChoose={(id) => {
              setJob(id);
              setPanel("job");
            }}
            onNew={() => setAdding(true)}
            onWork={() => place.ask("choose", name)}
          />
        ) : list.data === undefined || name !== undefined ? (
          <p className="empty">{list.error ?? read.error ?? t`Loading…`}</p>
        ) : (
          <div className="env-scroll">
            <div className="first-env-screen">
              <section className="dialog is-inline" aria-labelledby="cp-none-t">
                <h1 className="dialog-title" id="cp-none-t">
                  <Trans>Run on another computer</Trans>
                </h1>
                <p className="dialog-note">
                  <Trans>
                    For work that takes days, or more memory than this computer has. You work in one
                    of its folders as you do here, or you send it one script and the results come
                    back tied to the code that made them.
                  </Trans>
                </p>
                <p className="dialog-note">
                  <Trans>
                    It works with any computer with Linux that you reach with ssh, such as a
                    workstation or a cluster with Slurm, and with Google Colab.
                  </Trans>
                </p>
                <div className="dialog-actions">
                  <button className="btn btn-primary" type="button" onClick={() => setAdding(true)}>
                    <Trans>Add a computer</Trans>
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}
      </main>
      {name !== undefined && (
        <aside className="dock an-dock" aria-label={t`Dock`}>
          <Tabs<"agent" | "job">
            prefix="dock"
            label={t`Dock panels`}
            tabs={[
              { id: "agent", label: t`Agent`, icon: "sparkle" },
              { id: "job", label: t`Job`, icon: "list-checks" },
            ]}
            selected={panel}
            onSelect={setPanel}
          />
          <div
            className="dock-body"
            role="tabpanel"
            id="panel-dock-job"
            aria-labelledby="tab-dock-job"
            hidden={panel !== "job"}
          >
            <div className="dock-scroll" tabIndex={0} role="region" aria-label={t`The chosen job`}>
              {failure !== undefined && <Failure>{failure}</Failure>}
              {about !== undefined && other !== undefined ? (
                <QueuedJobCard key={other.id} job={other} about={about} />
              ) : shown === undefined ? (
                <p className="meta">
                  <Trans>Choose a job to see what it printed and what it made.</Trans>
                </p>
              ) : (
                <FarJobCard
                  key={shown.id}
                  job={shown}
                  answered={about?.computer.answered}
                  silent={about?.computer.silent !== undefined}
                  queues={about?.manages === true ? about.queues : undefined}
                  onFailure={(error) => setFailure(messageOf(error))}
                />
              )}
            </div>
          </div>
          <div
            className="dock-body"
            role="tabpanel"
            id="panel-dock-agent"
            aria-labelledby="tab-dock-agent"
            hidden={panel !== "agent"}
          >
            <PlaceAgent
              key={name}
              placeholder={t`Ask about this computer`}
              about={t`The computer ${name}`}
              subject={`About the computer ${name}`}
            />
          </div>
        </aside>
      )}
      {place.dialogs}
      {adding && list.data !== undefined && (
        <AddComputer
          services={list.data.services}
          onClose={(added) => {
            setAdding(false);
            if (added === undefined) return;
            reload();
            choose(added);
          }}
        />
      )}
    </>
  );
}
