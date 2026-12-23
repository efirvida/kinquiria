// biome-ignore-all lint/a11y: the mockup draws these controls with ARIA roles on generic elements, and the parity gate pins that markup
import { useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { HREF, type Route } from "../../route";
import { Icon, type IconName } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";
import { About } from "./About";
import { Appearance } from "./Appearance";
import { Latex } from "./Latex";
import { Models } from "./Models";
import { Notifications } from "./Notifications";
import { Permissions } from "./Permissions";
import { Providers } from "./Providers";
import { Sources } from "./Sources";
import { type Scope, SettingsValues } from "./shared";
import { useSettingsSheet } from "./sheet";
import { Tools } from "./Tools";

const sections: readonly { route?: Route; label: string; icon: IconName }[] = [
  { route: "settings-models", label: "Models", icon: "bot" },
  { route: "settings-sources", label: "Data sources", icon: "database" },
  { route: "settings-tools", label: "Tools and packages", icon: "hammer" },
  { route: "environments", label: "Environments", icon: "box" },
  { route: "settings-permissions", label: "Permissions", icon: "shield-check" },
  { route: "settings-latex", label: "Editor and LaTeX", icon: "file-code" },
  { route: "settings-appearance", label: "Appearance", icon: "palette" },
  { route: "settings-notifications", label: "Notifications", icon: "bell" },
  { route: "settings-about", label: "About", icon: "info" },
];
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
  useSettingsSheet();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<Scope>(closed ? "user" : "project");
  const providers = useRequest("providers.list", {});
  // Plugins finish loading after the window opens; their providers arrive as an event.
  useEvent("providers.changed", () => providers.reload());
  const credentials = useRequest("sources.credentials.list", {});
  const current = route === "settings" ? "settings-models" : route;
  const count = providers.data?.providers.filter((p) => p.status === "Connected").length ?? 0;
  const keys =
    credentials.data?.credentials.filter((c) => c.set && c.name !== "CORE_API_KEY").length ?? 0;
  return (
    <>
      <aside className="sidepanel settings-side" aria-label="Settings sections">
        <div className="panel-head">
          <h2 className="panel-title">Settings</h2>
        </div>
        <div className="panel-tools">
          <div className="field">
            <Icon name="search" />
            <label className="sr-only" htmlFor="settings-search">
              Search settings
            </label>
            <input
              id="settings-search"
              className="input"
              type="search"
              placeholder="Search settings"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="panel-body">
          <nav className="tree" aria-label="Settings sections">
            {sections
              .filter((s) => s.label.toLowerCase().includes(search.toLowerCase()))
              .map((s) => (
                <a
                  className="tree-row"
                  key={s.label}
                  href={s.route ? HREF[s.route] : undefined}
                  role="link"
                  {...(!s.route ? unavailable(`${s.label} has no settings service`) : {})}
                  aria-current={
                    s.route === current ||
                    (s.route === "settings-models" && current === "settings-providers")
                      ? "page"
                      : undefined
                  }
                >
                  <Icon name={s.icon} />
                  <span className="label">{s.label}</span>
                  {s.route === "settings-models" && (
                    <span className="trail">
                      <span className="tag">{count ? `${count} connected` : "none connected"}</span>
                    </span>
                  )}
                  {s.route === "settings-sources" && (
                    <span className="trail">
                      <span className="tag">{keys} keys set</span>
                    </span>
                  )}
                  {s.route === "settings-tools" && (
                    <span className="trail">
                      <span className="tag">0 installing</span>
                    </span>
                  )}
                </a>
              ))}
          </nav>
        </div>
      </aside>
      <main className="main settings-main" aria-label="Settings">
        <div className="tabbar" role="tablist" aria-label="Open views">
          <button className="tab" role="tab" aria-selected="true" type="button">
            <Icon name="sliders" />
            Settings
            <span className="tab-close" aria-hidden="true">
              <Icon name="x" size="sm" />
            </span>
          </button>
        </div>
        <SettingsValues scope={scope}>
          {current !== "settings-providers" &&
            current !== "settings-appearance" &&
            current !== "settings-latex" &&
            current !== "settings-permissions" &&
            current !== "settings-about" && (
              <div className="scope-bar">
                <div className="seg" role="group" aria-label="Scope of these settings">
                  <button
                    type="button"
                    aria-pressed={scope === "user"}
                    onClick={() => setScope("user")}
                  >
                    Defaults for all projects
                  </button>
                  <button
                    type="button"
                    aria-pressed={scope === "project"}
                    disabled={closed}
                    title={closed ? "No project is open" : undefined}
                    onClick={() => setScope("project")}
                  >
                    This project (overrides)
                  </button>
                </div>
                <p className="meta">
                  Showing{" "}
                  <strong>{scope === "project" ? projectName : "Defaults for all projects"}</strong>
                  . A row that differs from the defaults is tagged{" "}
                  <span className="tag tag-over">overridden</span>.
                </p>
              </div>
            )}
          <div className="set-scroll">
            <div
              className={`set-col${current === "settings-providers" ? "" : " set-wide"}${current === "settings-latex" ? " lx" : ""}${current === "settings-permissions" || current === "settings-about" ? " set-page" : ""}`}
            >
              {current === "settings-models" && <Models onProvidersChanged={providers.reload} />}
              {current === "settings-providers" && <Providers onChanged={providers.reload} />}
              {current === "settings-sources" && <Sources onChanged={credentials.reload} />}
              {current === "settings-tools" && <Tools />}
              {current === "settings-latex" && <Latex />}
              {current === "settings-appearance" && <Appearance />}
              {current === "settings-notifications" && <Notifications />}
              {current === "settings-permissions" && <Permissions />}
              {current === "settings-about" && <About />}
            </div>
          </div>
        </SettingsValues>
      </main>
    </>
  );
}
