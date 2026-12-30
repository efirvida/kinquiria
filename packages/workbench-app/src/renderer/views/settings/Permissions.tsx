import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { HREF, useSettingsPlace } from "../../route";
import { ALLOW_BUBBLEWRAP } from "../../setup/IsolationSteps";
import type { Readiness } from "../../setup/setup-items";
import { Command } from "../../ui/Command";
import { Icon } from "../../ui/Icon";
import type { Place } from "../files/menus";
import { placesIn, REMEMBERED } from "../files/places";
import { Block, PageHead, Say, SetDialog } from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

function IsolateSteps({ on, onClose }: { on: Readiness; onClose(): void }) {
  const forbidden = on.sandbox.problem === "forbidden";
  return (
    <SetDialog
      id="dlg-isolate"
      title={<Trans>Let the agent’s commands run isolated</Trans>}
      onClose={onClose}
    >
      <p className="dlg-text">
        {forbidden ? (
          <Trans>
            The application needs bubblewrap. It is installed, and the system does not let it work:
            Ubuntu 24.04 and later forbid it. In a terminal:
          </Trans>
        ) : (
          <Trans>
            The application needs three small programs of your system: bubblewrap, socat and
            ripgrep.
          </Trans>
        )}
      </p>
      <ol className="set-steps">
        <li>
          {forbidden ? (
            <>
              <Trans>Allow bubblewrap, and no other program:</Trans>
              {ALLOW_BUBBLEWRAP.map((line) => (
                <Command key={line} line={line} />
              ))}
            </>
          ) : on.system.isolation === undefined ? (
            <Trans>Install it as your system does it.</Trans>
          ) : (
            <>
              <Trans>Run this in a terminal:</Trans>
              <Command line={on.system.isolation} />
            </>
          )}
        </li>
        <li>
          <Trans>Come back here. The application checks again by itself.</Trans>
        </li>
      </ol>
      <div className="dialog-actions">
        <button className="btn" type="button" data-autofocus="" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}

/** Whether the agent's commands run isolated on this computer, looked at again when the window comes back to the front. */
function Isolation() {
  const { t } = useLingui();
  const found = useRequest("startup.readiness", {});
  const place = useSettingsPlace();
  const [asked, setAsked] = useState(false);
  const [steps, setSteps] = useState(place === "isolate");
  const { reload, loading } = found;
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  const isolated = found.data?.sandbox.available;
  const forbidden = found.data?.sandbox.problem === "forbidden";
  return (
    <Block id="isolation" title={t`Isolation`}>
      <ul className="rows card" aria-label={t`Isolation`}>
        {isolated === true && (
          <li>
            <div className="grow">
              <p className="row-title">
                <Trans>The agent’s commands run isolated</Trans>
              </p>
              <p className="meta">
                <Trans>
                  Each one reaches only the files and the sites that it names when you are asked.
                  Notebook cells run with your own rights, whoever wrote them.
                </Trans>
              </p>
            </div>
            <div className="acts">
              <span className="st is-on">
                <Icon name="check-circle" />
                <Trans>On</Trans>
              </span>
            </div>
          </li>
        )}
        {isolated === false && (
          <li>
            <div className="grow">
              <p className="row-title">
                <Trans>The agent’s commands cannot run isolated here</Trans>
              </p>
              <p className="warn-line">
                <Icon name="alert" />
                <span>
                  <Trans>
                    So the agent does not run commands. Everything else works. Notebook cells run
                    with your own rights.
                  </Trans>
                </span>
              </p>
              {asked && !loading && (
                <p className="say" role="status">
                  {forbidden ? (
                    <Trans>Checked now: the system still does not let bubblewrap work.</Trans>
                  ) : (
                    <Trans>Checked now: bubblewrap is still not installed.</Trans>
                  )}
                </p>
              )}
            </div>
            <div className="acts">
              <button className="btn btn-sm" type="button" onClick={() => setSteps(true)}>
                <Trans>Show how to fix it…</Trans>
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                onClick={() => {
                  setAsked(true);
                  reload();
                }}
              >
                <Trans>Check again</Trans>
              </button>
            </div>
          </li>
        )}
        {isolated === undefined && (
          <li>
            <p className="meta" role="status">
              {found.error ?? <Trans>Looking at this computer…</Trans>}
            </p>
          </li>
        )}
      </ul>
      {steps && found.data !== undefined && isolated !== true && (
        <IsolateSteps
          on={found.data}
          onClose={() => {
            setSteps(false);
            if (place === "isolate")
              window.history.replaceState(null, "", HREF["settings-permissions"]);
          }}
        />
      )}
    </Block>
  );
}

/** What no setting changes: the agent's own tools ask for these every time (ADR-0014, ADR-0017, ADR-0008). */
function Asks() {
  const { t } = useLingui();
  const always = [
    { what: t`Making a claim final`, why: t`Others can then cite it.` },
    {
      what: t`Marking a source as retracted`,
      why: t`It warns about every claim that rests on it.`,
    },
    {
      what: t`Adding a reference to your library`,
      why: t`What the agent finds waits until you accept it.`,
    },
    { what: t`Joining a word to a concept of your vocabulary` },
  ];
  return (
    <Block id="asks" title={t`The agent always asks before`}>
      <ul className="rows card" aria-label={t`The agent always asks before`}>
        {always.map(({ what, why }) => (
          <li key={what}>
            <div className="grow">
              <p className="row-title">{what}</p>
              {why !== undefined && <p className="meta">{why}</p>}
            </div>
            <div className="acts">
              <span className="always">
                <Icon name="lock" />
                <Trans>Always</Trans>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </Block>
  );
}

type Answer = Methods["notebook.permissions.list"]["result"]["permissions"][number];

/** What an answer allows, in words: "Run cells in fatigue.ipynb". */
function useAnswerWords() {
  const { t } = useLingui();
  return ({ kind, scope, notebook = "", site = "", tool = "" }: Answer): string => {
    const name = notebook.split("/").at(-1) ?? notebook;
    const where =
      scope === "notebook"
        ? t`in ${name}`
        : scope === "project"
          ? t`in this project`
          : t`in all projects`;
    switch (kind) {
      case "run":
        return t`Run cells ${where}`;
      case "edit":
        return t`Edit cells ${where}`;
      case "run-script":
        return t`Run scripts ${where}`;
      case "edit-script":
        return t`Edit scripts ${where}`;
      case "restart":
        return t`Restart the kernel ${where}`;
      case "connector": {
        const [program = "", use = ""] = tool.split(/\/(.*)/s);
        return t`Use ${use} of ${program.replace(/-[0-9a-f]{6}$/, "")} ${where}`;
      }
      case "site":
        return t`Connect to ${site} ${where}`;
    }
  };
}

/** The questions the person asked not to hear again (ADR-0052, ADR-0060, ADR-0064), each with its way back. */
function Remembered() {
  const { t } = useLingui();
  const bridge = useBridge();
  const list = useRequest("notebook.permissions.list", {});
  const words = useAnswerWords();
  const { busy, problem, run } = useWork();
  // From the narrowest to the widest.
  const answers = ["notebook", "project", "everywhere"].flatMap((scope) =>
    (list.data?.permissions ?? []).filter((one) => one.scope === scope),
  );
  // The places Files goes to without asking belong to the person (ADR-0060 §4b).
  const settings = useSettings();
  const places = placesIn(settings.all[REMEMBERED]?.value);
  const placeWords: Record<Place, string> = {
    analysis: t`Go to Analysis to open a notebook`,
    notes: t`Go to Notes to open a map`,
    claims: t`Go to Claims from a manuscript`,
    library: t`Go to Library from a manuscript`,
  };
  const forget = (gone: { answers?: readonly Answer[]; places?: readonly Place[] }) =>
    void run(async () => {
      for (const { kind, scope, notebook, site, tool } of gone.answers ?? [])
        await bridge.request("notebook.permissions.forget", {
          kind,
          scope,
          ...(notebook === undefined ? {} : { notebook }),
          ...(site === undefined ? {} : { site }),
          ...(tool === undefined ? {} : { tool }),
        });
      if (gone.places !== undefined && gone.places.length > 0)
        await bridge.request("settings.set", {
          scope: "user",
          key: REMEMBERED,
          value: places.filter((place) => !gone.places?.includes(place)).join(","),
        });
    }).then(() => {
      list.reload();
      settings.reload();
    });
  const rows = [
    ...answers.map((answer) => ({
      id: `${answer.kind}:${answer.scope}:${answer.notebook ?? answer.site ?? ""}`,
      what: words(answer),
      how: t`Allowed without asking`,
      forget: () => forget({ answers: [answer] }),
    })),
    ...places.map((place) => ({
      id: place,
      what: placeWords[place],
      how: t`Without asking`,
      forget: () => forget({ places: [place] }),
    })),
  ];
  return (
    <Block
      id="remembered"
      title={t`Answers you asked to remember`}
      note={<Trans>Forget one, and the application asks again.</Trans>}
      action={
        rows.length > 0 && (
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            id="forget-all"
            disabled={busy}
            onClick={() => forget({ answers, places })}
          >
            <Trans>Forget all</Trans>
          </button>
        )
      }
    >
      <Say bad>{problem ?? list.error}</Say>
      {rows.length > 0 ? (
        <ul className="rows card" aria-label={t`Answers you asked to remember`}>
          {rows.map(({ id, what, how, forget: forgetIt }) => {
            const inside = what.charAt(0).toLowerCase() + what.slice(1);
            return (
              <li key={id}>
                <div className="grow">
                  <p className="row-title">{what}</p>
                  <p className="meta">{how}</p>
                </div>
                <div className="acts">
                  <button
                    className="btn btn-sm btn-ghost"
                    type="button"
                    aria-label={t`Forget: ${inside}`}
                    disabled={busy}
                    onClick={forgetIt}
                  >
                    <Trans>Forget</Trans>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        list.data !== undefined && (
          <p className="meta set-empty" role="status">
            <Trans>Nothing is remembered. The application asks each time.</Trans>
          </p>
        )
      )}
    </Block>
  );
}

/** Settings › Permissions (settings.html). */
export function Permissions() {
  const { t } = useLingui();
  const { closed } = useSettings();
  return (
    <>
      <PageHead title={t`Permissions`}>
        <Trans>What the agent may do on its own. What you run yourself is not limited here.</Trans>
      </PageHead>
      <Isolation />
      <Asks />
      {!closed && <Remembered />}
    </>
  );
}
