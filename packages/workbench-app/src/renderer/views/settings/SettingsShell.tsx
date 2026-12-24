import { Trans, useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { HREF, type Route, settingsAt, useSettingsPlace } from "../../route";
import { Icon } from "../../ui/Icon";
import { About } from "./About";
import { Agent } from "./Agent";
import { Appearance } from "./Appearance";
import { Library } from "./Library";
import { Notebooks } from "./Notebooks";
import { Notifications } from "./Notifications";
import { Permissions } from "./Permissions";
import { usePlace } from "./page";
import { SECTIONS, type SettingsPage, type SettingsSection, sectionOf } from "./sections";
import { type Scope, SettingsValues } from "./shared";
import { useSettingsSheet } from "./sheet";
import { Writing } from "./Writing";

const PAGES: Record<SettingsPage, () => React.ReactNode> = {
  "settings-models": Agent,
  "settings-sources": Library,
  "settings-notebooks": Notebooks,
  "settings-latex": Writing,
  "settings-appearance": Appearance,
  "settings-notifications": Notifications,
  "settings-permissions": Permissions,
  "settings-about": About,
};

/** The pages of Settings, and a search over what each of them has. */
function Sections({ current }: { current: SettingsSection }) {
  const { t } = useLingui();
  const [text, setText] = useState("");
  const words = text.trim().toLowerCase();
  const hits =
    words === ""
      ? []
      : SECTIONS.flatMap((section) =>
          section.found
            .filter(([label]) => `${t(label)} ${t(section.name)}`.toLowerCase().includes(words))
            .map(([label, place]) => ({ section, label: t(label), place })),
        );
  return (
    <aside className="sidepanel" aria-label={t`Settings sections`}>
      <div className="panel-head">
        <h2 className="panel-title">
          <Trans>Settings</Trans>
        </h2>
      </div>
      <div className="panel-tools">
        <div className="field">
          <Icon name="search" />
          <label className="sr-only" htmlFor="settings-search">
            <Trans>Search settings</Trans>
          </label>
          <input
            className="input"
            id="settings-search"
            type="search"
            placeholder={t`Search settings`}
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      </div>
      <div className="panel-body">
        {words === "" && (
          <nav className="tree" aria-label={t`Settings sections`}>
            {SECTIONS.map(({ page, name, icon }) => (
              <a
                className="tree-row"
                key={page}
                href={HREF[page]}
                aria-current={page === current.page ? "page" : undefined}
              >
                <Icon name={icon} />
                <span className="label">{t(name)}</span>
              </a>
            ))}
          </nav>
        )}
        {hits.length > 0 && (
          <nav className="tree set-found" aria-label={t`Settings found`}>
            {hits.map(({ section, label, place }) => (
              <a
                className="tree-row set-hit"
                key={`${section.page} ${label}`}
                href={settingsAt(section.page, place)}
              >
                <Icon name={section.icon} />
                <span className="label">
                  {label}
                  <span className="meta">{t(section.name)}</span>
                </span>
              </a>
            ))}
          </nav>
        )}
        {words !== "" && hits.length === 0 && (
          <p className="meta set-none" role="status">
            <Trans>No setting matches “{text.trim()}”.</Trans>
          </p>
        )}
      </div>
      <p className="meta set-lock">
        <Icon name="lock" />
        <span>
          <Trans>Only you change these. The agent cannot.</Trans>
        </span>
      </p>
    </aside>
  );
}

export function SettingsShell({
  route,
  projectName,
  closed = false,
}: {
  route: Route;
  /** No project is open: these are the settings of all projects. */
  closed?: boolean;
  projectName?: string | undefined;
}) {
  const { t } = useLingui();
  const [chosen, setChosen] = useState<Scope>("project");
  const current = sectionOf(route);
  useSettingsSheet(current.page === "settings-appearance");
  const fixed = closed || current.computer === true;
  const scope = closed ? "user" : chosen;
  const why = closed
    ? t`No project is open, so these are the settings of all your projects.`
    : t`These settings are the same in all your projects.`;
  const shown = fixed ? "user" : scope;
  const Page = PAGES[current.page];
  const scroller = useRef<HTMLDivElement>(null);
  usePlace(scroller, useSettingsPlace());
  return (
    <>
      <Sections current={current} />
      <main className="main" aria-label={t`Settings`}>
        <div className="scope-bar">
          {/* biome-ignore lint/a11y/useSemanticElements: the mockup's segmented control is a group of buttons */}
          <div
            className="seg"
            id="scope"
            role="group"
            aria-label={t`Which projects these settings are for`}
          >
            <button
              type="button"
              aria-pressed={shown === "project"}
              disabled={fixed}
              title={fixed ? why : undefined}
              onClick={() => setChosen("project")}
            >
              <Trans>This project</Trans>
            </button>
            <button
              type="button"
              aria-pressed={shown === "user"}
              onClick={() => {
                if (!fixed) setChosen("user");
              }}
            >
              <Trans>All projects</Trans>
            </button>
          </div>
          <p className="meta" id="scope-note" role="status">
            {fixed ? (
              why
            ) : scope === "project" ? (
              <Trans>What you change here is only for {projectName}.</Trans>
            ) : (
              <Trans>A project can have its own value instead.</Trans>
            )}
          </p>
        </div>
        <div className="set-scroll" ref={scroller} key={current.page}>
          <div className="set-col set-page">
            <SettingsValues scope={shown} closed={closed}>
              <Page />
            </SettingsValues>
          </div>
        </div>
      </main>
    </>
  );
}
