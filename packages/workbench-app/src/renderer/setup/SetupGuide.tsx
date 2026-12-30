import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useBridge } from "../bridge/bridge";
import { settingsAt } from "../route";
import { Choice } from "../ui/Choice";
import { Command } from "../ui/Command";
import { Fold } from "../ui/Fold";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { IsolationSteps } from "./IsolationSteps";
import { SetupItem } from "./SetupItem";
import { onlyTectonic, type Readiness } from "./setup-items";
import { useLatexChoice } from "./useLatexChoice";
import type { Setup } from "./useSetup";

interface Step {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  readonly text: string;
  readonly ready: boolean;
  readonly body: ReactNode;
}

function Line({ title, text, end }: { title: string; text: ReactNode; end?: ReactNode }) {
  return (
    <li className="step-row">
      <div className="grow">
        <p className="row-title">{title}</p>
        <p className="meta">{text}</p>
      </div>
      {end !== undefined && <div className="acts">{end}</div>}
    </li>
  );
}

const Ready = () => (
  <span className="st is-on">
    <Icon name="check-circle" />
    <Trans>Ready</Trans>
  </span>
);

function Again({ setup }: { setup: Setup }) {
  const { reload, loading } = setup.found;
  return (
    <button className="btn btn-sm" type="button" disabled={loading} onClick={reload}>
      <Icon name="refresh" />
      <Trans>Look again</Trans>
    </button>
  );
}

/** The LaTeX of the person, the application's Tectonic, or both to choose from; and what is missing in the first. */
function Pdf({ on, setup }: { on: Readiness; setup: Setup }) {
  const { t } = useLingui();
  const { use, problem } = useLatexChoice(setup.found.reload);
  const { own, kept, managed } = on.tex;
  const tectonic = (
    <SetupItem
      id="tectonic"
      title="Tectonic"
      on={onlyTectonic(on)}
      setup={setup}
      className="step-row"
    />
  );
  if (own === undefined)
    return (
      <>
        <ul className="setup-steps">{tectonic}</ul>
        {kept === undefined && (
          <Fold
            className="is-folded"
            id="own-latex"
            label={<Trans>Install a complete LaTeX instead</Trans>}
          >
            <p className="meta">
              {on.system.latex === undefined ? (
                <Trans>
                  Needed for minted and other special packages. Install TeX Live, latexmk and Biber
                  as your system does it, and come back.
                </Trans>
              ) : (
                <Trans>
                  Needed for minted and other special packages. It takes several GB. Run this in a
                  terminal and come back:
                </Trans>
              )}
            </p>
            {on.system.latex !== undefined && <Command line={on.system.latex} />}
          </Fold>
        )}
      </>
    );
  const name = own.name ?? t`Your LaTeX`;
  const mine = <Trans>Your own copy, at {own.at}. The application never changes it.</Trans>;
  const version = kept?.version;
  return (
    <>
      {kept === undefined ? (
        <ul className="setup-steps">
          <Line title={t`LaTeX: ${name}`} text={mine} end={<Ready />} />
          {tectonic}
        </ul>
      ) : (
        <fieldset className="choices">
          <legend className="sr-only">
            <Trans>LaTeX to use</Trans>
          </legend>
          <Choice among="latex" checked={managed !== true} onChange={() => use("own")} label={name}>
            {mine}
          </Choice>
          <Choice
            among="latex"
            checked={managed === true}
            onChange={() => use("application")}
            label={["Tectonic", version].filter(Boolean).join(" ")}
          >
            <Trans>
              In the application’s folder. It fetches the packages a document needs while it builds.
            </Trans>
          </Choice>
        </fieldset>
      )}
      {problem !== undefined && (
        <p className="warn-line" role="alert">
          <Icon name="alert" />
          <span>{problem}</span>
        </p>
      )}
      {own.lacks.includes("biber") && (
        <div className="lacks">
          <p className="warn-line">
            <Icon name="alert" />
            <span>
              <Trans>
                Biber is missing, so documents that use biblatex cannot be built with {name}.
              </Trans>
            </span>
          </p>
          {on.system.biber !== undefined && (
            <>
              <p className="meta">
                <Trans>To install it, run this in a terminal and come back:</Trans>
              </p>
              <Command line={on.system.biber} />
            </>
          )}
          <Again setup={setup} />
        </div>
      )}
    </>
  );
}

function useSteps(on: Readiness, setup: Setup): readonly Step[] {
  const { t, i18n } = useLingui();
  const names = new Intl.ListFormat(i18n.locale === "es" ? "es" : "en").format(
    on.provider.connected.map((provider) => provider.name),
  );
  const isolated = on.sandbox.available;
  return [
    {
      id: "agent",
      label: t`The agent`,
      title: t`Connect the agent`,
      text: t`It reads, searches and writes with you. It needs a model provider, with a key or your account. Without it, everything you do by hand works.`,
      ready: names !== "",
      body: (
        <ul className="setup-steps">
          {names === "" ? (
            <Line
              title={t`Model provider`}
              text={t`None is connected.`}
              end={
                <a className="btn btn-sm" href={settingsAt("settings-models", "connect")}>
                  <Trans>Connect…</Trans>
                </a>
              }
            />
          ) : (
            <Line title={t`Model provider`} text={`${names}.`} end={<Ready />} />
          )}
        </ul>
      ),
    },
    {
      id: "pdf",
      label: t`PDF of your manuscripts`,
      title: t`Make PDFs of your manuscripts`,
      text: t`Manuscripts are written in LaTeX. Without it you can write, but not make a PDF.`,
      ready: on.tex.found,
      body: <Pdf on={on} setup={setup} />,
    },
    {
      id: "notebooks",
      label: t`Notebooks and scripts`,
      title: t`Run notebooks and scripts`,
      text: t`Python, R or Julia, each project with its own packages. Without it, notebooks open but cannot run.`,
      ready: on.pixi.found,
      body: (
        <ul className="setup-steps">
          <SetupItem id="pixi" on={on} setup={setup} className="step-row" />
        </ul>
      ),
    },
    // Outside Linux there is nothing to install for it, and nothing to decide.
    ...(isolated || on.sandbox.problem === "forbidden" || on.system.linux === true
      ? [
          {
            id: "isolation",
            label: t`Isolation`,
            title: t`Let the agent’s commands run isolated`,
            text: t`The agent runs its commands where they can touch only your project. Without it, the agent does not run commands. Everything else works.`,
            ready: isolated,
            body: (
              <>
                <ul className="setup-steps">
                  <Line
                    title={t`Isolation`}
                    text={
                      isolated
                        ? t`The agent’s commands run isolated.`
                        : t`The application needs three small programs of your system: bubblewrap, socat and ripgrep.`
                    }
                    end={isolated ? <Ready /> : <Again setup={setup} />}
                  />
                </ul>
                {!isolated && <IsolationSteps on={on} />}
              </>
            ),
          },
        ]
      : []),
    {
      id: "optional",
      label: t`Optional`,
      title: t`Add these when you want them`,
      text: t`They work on this computer, without the network. You can also add them later.`,
      ready: on.grammar.installed && on.model.installed && on.memory.installed,
      body: (
        <ul className="setup-steps">
          <SetupItem id="ltex" on={on} setup={setup} className="step-row" />
          <SetupItem id="meaning" on={on} setup={setup} className="step-row" />
          <SetupItem id="memory" on={on} setup={setup} className="step-row" />
        </ul>
      ),
    },
  ];
}

/** The assistant of the first start (setup-guide.js of the mockups): one subject on each step, and nothing compulsory. */
export function SetupGuide({
  on,
  setup,
  onClose,
}: {
  on: Readiness;
  setup: Setup;
  onClose(): void;
}) {
  const { t } = useLingui();
  const steps = useSteps(on, setup);
  const [at, setAt] = useState(0);
  const { reload } = setup.found;
  const bridge = useBridge();
  // It opens by itself once. When that cannot be kept, it opens again at the next start.
  useEffect(() => {
    bridge
      .request("settings.set", { scope: "user", key: "startup.guideSeen", value: true })
      .catch(() => undefined);
  }, [bridge]);
  // What the person installs in a terminal is found when they come back.
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  const step = steps[Math.min(at, steps.length - 1)] as Step;
  const last = at >= steps.length - 1;
  const { name } = on.system;
  return createPortal(
    <Modal
      title=""
      className="is-modal set-dialog setup-guide"
      labelledBy="guide-title"
      onCancel={onClose}
    >
      <div>
        <h2 className="dialog-title" id="guide-title">
          <Trans>Set up this computer</Trans>
        </h2>
        <p className="meta">
          <Trans>{name}. Nothing here is compulsory, and you can come back later.</Trans>
        </p>
      </div>
      <div className="guide-cols">
        <nav aria-label={t`Steps`}>
          <ol>
            {steps.map(({ id, label, ready }, index) => (
              <li key={id}>
                <button
                  type="button"
                  className="guide-step"
                  aria-current={step.id === id ? "step" : undefined}
                  onClick={() => setAt(index)}
                >
                  {ready ? (
                    <Icon name="check-circle" />
                  ) : (
                    <span className="guide-n" aria-hidden="true">
                      {index + 1}
                    </span>
                  )}
                  <span>{label}</span>
                  {ready && (
                    <span className="sr-only">
                      <Trans>Ready</Trans>
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <div className="guide-body" key={step.id}>
          <h3>{step.title}</h3>
          <p className="dlg-text">{step.text}</p>
          {step.body}
        </div>
      </div>
      <div className="dialog-actions">
        {at > 0 && (
          <button className="btn btn-ghost" type="button" onClick={() => setAt(at - 1)}>
            <Trans>Back</Trans>
          </button>
        )}
        <button
          className="btn btn-primary"
          type="button"
          data-autofocus=""
          onClick={last ? onClose : () => setAt(at + 1)}
        >
          {last ? <Trans>Done</Trans> : <Trans>Next</Trans>}
        </button>
      </div>
    </Modal>,
    document.body,
  );
}
