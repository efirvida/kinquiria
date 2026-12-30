import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useRef, useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../../product";
import { HREF, settingsAt } from "../../route";
import { SetupGuide } from "../../setup/SetupGuide";
import { SetupItem } from "../../setup/SetupItem";
import {
  type Readiness,
  SETUP_IDS,
  type SetupId,
  setupState,
  sortSetup,
} from "../../setup/setup-items";
import { useSetup } from "../../setup/useSetup";
import { Fold } from "../../ui/Fold";
import { HelpButton } from "../../ui/HelpButton";
import { Icon } from "../../ui/Icon";
import { Mark } from "../../ui/Mark";
import { ThemeMenu } from "../../ui/ThemeMenu";
import { useSettingsSheet } from "../settings/sheet";
import type { StartupState } from "./controller";
import {
  Recents,
  type StartupController,
  useOpenExample,
  useOpenFolder,
  useOpenReview,
} from "./StartupDialog";

/** Everything before a project is open (welcome.html). Launch shows this page and opens nothing by itself (ADR-0037). */
export function Welcome({
  state,
  controller,
}: {
  state: StartupState;
  controller: StartupController;
}) {
  const { t } = useLingui();
  useSettingsSheet();
  const openFolder = useOpenFolder(controller);
  const openExample = useOpenExample(controller);
  const openReview = useOpenReview(controller);
  const start = useRef<HTMLButtonElement>(null);
  const { session } = state;
  const recent = session?.recent ?? [];
  const first = session !== undefined && recent.length === 0;
  return (
    <div className={`app${first ? " is-first" : ""}`}>
      <header className="titlebar">
        <div className="titlebar-start">
          <Mark />
          <span className="lockup">
            <span className="b">{PRODUCT_NAME}</span>
          </span>
        </div>
        <div />
        <div className="titlebar-end">
          <HelpButton />
          <ThemeMenu />
        </div>
      </header>
      <main className="welcome" aria-label={t`Welcome`}>
        <div className="welcome-inner">
          <header className="hero">
            <Mark />
            <h1 className="lockup lockup-lg">
              <span className="b">{PRODUCT_NAME}</span>
            </h1>
            <p className="tagline">
              <Trans>From first question to scientific work. Human-led. AI-assisted.</Trans>
            </p>
            <div className="hero-actions">
              <button
                className="btn btn-primary btn-lg"
                type="button"
                ref={start}
                onClick={() => controller.show("new")}
              >
                <Icon name="plus" />
                <Trans>New project…</Trans>
              </button>
              <button className="btn btn-lg" type="button" onClick={openFolder}>
                <Icon name="folder-open" />
                <Trans>Open project…</Trans>
              </button>
              <button
                className="btn btn-lg btn-ghost"
                type="button"
                title={t`A finished study to look around in. You choose the folder where its copy goes.`}
                onClick={openExample}
              >
                <Trans>Open an example…</Trans>
              </button>
              <button
                className="btn btn-lg btn-ghost"
                type="button"
                title={t`A file somebody sent you: .kqreview`}
                onClick={openReview}
              >
                <Trans>Open a review copy…</Trans>
              </button>
            </div>
          </header>
          {session !== undefined && (
            <div className="welcome-grid">
              {!first && (
                <section aria-labelledby="recent-title" id="recent">
                  <div className="block-head">
                    <h2 className="block-title" id="recent-title">
                      <Trans>Recent projects</Trans>
                    </h2>
                    <button
                      className="btn btn-ghost btn-sm"
                      type="button"
                      onClick={() => {
                        start.current?.focus();
                        void controller.clearRecent();
                      }}
                    >
                      <Trans>Clear list</Trans>
                    </button>
                  </div>
                  <Recents
                    full
                    projects={recent}
                    home={session.home}
                    open={(project) => void controller.open(project)}
                  />
                </section>
              )}
              <GettingReady first={first} busy={state.view !== "closed"} />
            </div>
          )}
        </div>
      </main>
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: a footer of the app is the page's contentinfo landmark, which takes a name. */}
      <footer className="statusbar" aria-label={t`Status bar`}>
        <div>
          <a className="sb-item" href={HREF["settings-about"]}>
            {PRODUCT_NAME} {PRODUCT_VERSION}
          </a>
        </div>
        <div />
      </footer>
    </div>
  );
}

function Row({ title, children, end }: { title: string; children: ReactNode; end?: ReactNode }) {
  return (
    <li className="step-row">
      <div className="grow">
        <p className="row-title">{title}</p>
        {children}
      </div>
      {end !== undefined && <div className="acts">{end}</div>}
    </li>
  );
}

/** Who answers for the agent, in the words of the page. */
function AgentReady({ provider }: { provider: Readiness["provider"] }) {
  const { i18n } = useLingui();
  const [only, ...others] = provider.connected;
  if (only === undefined) return null;
  const names = new Intl.ListFormat(i18n.locale === "es" ? "es" : "en").format(
    provider.connected.map((connected) => connected.name),
  );
  return (
    <p className="meta">
      {others.length > 0 || only.how === "address" ? (
        `${names}.`
      ) : only.how === "account" ? (
        <Trans>{names}, signed in with your account.</Trans>
      ) : (
        <Trans>{names}, with your key.</Trans>
      )}
    </p>
  );
}

/** What this computer has and what is missing: the missing is in view, the ready is folded, the optional waits (welcome.js, `sort`). */
function GettingReady({ first, busy }: { first: boolean; busy: boolean }) {
  const { t } = useLingui();
  const setup = useSetup();
  // The assistant opens by itself once, when nobody has worked here before, and never over what the person has begun.
  const settings = useRequest("settings.get", first ? { scope: "user" } : null);
  const [asked, setAsked] = useState<boolean>();
  const guide = asked ?? (!busy && settings.data?.values["startup.guideSeen"]?.value === false);
  const { data: on, error } = setup.found;
  if (on === undefined)
    return (
      <section className="card setup" aria-labelledby="setup-title" id="setup">
        <h2 className="block-title" id="setup-title">
          <Trans>Getting ready</Trans>
        </h2>
        <p className="meta" id="setup-note">
          {error === undefined ? (
            <Trans>Looking at this computer…</Trans>
          ) : (
            <Trans>This computer could not be looked at: {error}</Trans>
          )}
        </p>
      </section>
    );
  const agent = on.provider.connected.length > 0;
  const isolated = on.sandbox.available;
  const states = Object.fromEntries(
    SETUP_IDS.map((id) => [id, setupState(id, on, setup.task(id))]),
  ) as Record<SetupId, ReturnType<typeof setupState>>;
  const { needs, missing, later, done } = sortSetup(states, agent, isolated);
  const items = (ids: readonly SetupId[]) =>
    ids.map((id) => (
      <SetupItem
        key={id}
        id={id}
        on={on}
        setup={setup}
        className="step-row"
        {...(id === "pixi" ? { title: t`Notebooks and scripts` } : {})}
      />
    ));
  const none = agent && isolated && missing.length === 0;
  const ready = done.length + (agent ? 1 : 0) + (isolated ? 1 : 0);
  return (
    <section className="card setup" aria-labelledby="setup-title" id="setup">
      <div className="block-head">
        <h2 className="block-title" id="setup-title">
          <Trans>Getting ready</Trans>
        </h2>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAsked(true)}>
          <Trans>Step by step…</Trans>
        </button>
      </div>
      {guide && <SetupGuide on={on} setup={setup} onClose={() => setAsked(false)} />}
      <p className="meta" id="setup-note">
        {none ? (
          <Trans>Everything is ready.</Trans>
        ) : needs ? (
          <Trans>Set up what you need, now or later. You can already open a project.</Trans>
        ) : (
          <Trans>Optional: add these when you want them.</Trans>
        )}
      </p>
      <ul className="setup-steps" id="missing" hidden={none}>
        {!agent && (
          <Row
            title={t`The agent`}
            end={
              <a className="btn btn-sm" href={settingsAt("settings-models", "connect")}>
                <Trans>Connect…</Trans>
              </a>
            }
          >
            <p className="meta">
              <Trans>Connect a model provider, with a key or your account.</Trans>
            </p>
          </Row>
        )}
        {!isolated && (
          <Row
            title={t`Isolation`}
            end={
              <a className="btn btn-sm" href={`${HREF["settings-permissions"]}/isolate`}>
                <Trans>Show how…</Trans>
              </a>
            }
          >
            <p className="st st-sm is-off">
              <Icon name="alert" />
              <Trans>Not available</Trans>
            </p>
            <p className="meta">
              <Trans>
                The agent's commands cannot run isolated here, so the agent does not run them.
                Everything else works.
              </Trans>
            </p>
          </Row>
        )}
        {items(missing)}
      </ul>
      {later.length > 0 && (
        <Fold
          className="is-folded"
          id="later"
          label={t`Optional`}
          end={<span className="meta">{later.length}</span>}
        >
          <ul className="setup-steps">{items(later)}</ul>
        </Fold>
      )}
      {ready > 0 && (
        <Fold
          className="is-folded"
          id="done"
          label={t`Ready`}
          end={<span className="meta">{ready}</span>}
        >
          <ul className="setup-steps">
            {agent && (
              <Row title={t`The agent`}>
                <AgentReady provider={on.provider} />
              </Row>
            )}
            {isolated && (
              <Row title={t`Isolation`}>
                <p className="meta">
                  <Trans>
                    The agent's commands run isolated. Notebook cells run with your own rights.
                  </Trans>
                </p>
              </Row>
            )}
            {items(done)}
          </ul>
        </Fold>
      )}
      <p className="meta setup-foot">
        <Trans>
          You can change all this later in <a href={HREF["settings-models"]}>Settings</a>.
        </Trans>
      </p>
    </section>
  );
}
