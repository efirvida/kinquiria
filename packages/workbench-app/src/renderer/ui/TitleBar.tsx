// biome-ignore-all lint/a11y/useValidAnchor: an unbuilt destination keeps the mockup's link role, with no address to follow
import { PRODUCT_NAME } from "../product";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import { togglePanel, usePanels } from "./panels";
import { ThemeMenu } from "./ThemeMenu";
import { unavailable } from "./Unavailable";

/**
 * The mockups' title bar. What the server cannot do yet (the welcome screen, switching project,
 * the command palette, notifications) is drawn as the mockup draws it and disabled with its
 * reason, never left out. The two links keep their link role, with no address to follow.
 */
export function TitleBar({
  projectName,
  hasDock,
}: {
  projectName?: string | undefined;
  hasDock: boolean;
}) {
  const panels = usePanels();
  return (
    <header className="titlebar">
      <div className="titlebar-start">
        <a
          className="mark-link"
          role="link"
          tabIndex={0}
          aria-label="Welcome screen"
          {...unavailable("Welcome screen")}
        >
          <Mark />
        </a>
        <span className="lockup">
          <span className="b">{PRODUCT_NAME}</span>
        </span>
        {projectName !== undefined && (
          <a
            className="project-switch"
            role="link"
            tabIndex={0}
            {...unavailable("Switching project")}
          >
            {projectName} <Icon name="chevron-down" size="sm" />
          </a>
        )}
      </div>
      <button className="palette-trigger" type="button" {...unavailable("Search everything")}>
        <Icon name="search" />
        <span className="grow">Search everything</span>
        <kbd>⌘K</kbd>
      </button>
      <div className="titlebar-end">
        <button
          className="btn btn-ghost btn-icon"
          type="button"
          aria-haspopup="dialog"
          aria-expanded="false"
          aria-label="Notifications: 0 need you"
          aria-disabled="true"
          title="Notifications: not yet available"
        >
          <Icon name="bell" />
        </button>
        <button
          className="btn btn-ghost btn-icon"
          type="button"
          aria-pressed={!panels.side.hidden}
          aria-label={panels.side.hidden ? "Show side panel" : "Hide side panel"}
          title={`${panels.side.hidden ? "Show" : "Hide"} the side panel (Ctrl+B)`}
          onClick={() => togglePanel("side")}
        >
          <Icon name="panel-left" />
        </button>
        <button
          className="btn btn-ghost btn-icon"
          type="button"
          aria-pressed={hasDock && !panels.dock.hidden}
          aria-label={panels.dock.hidden ? "Show dock" : "Hide dock"}
          title={
            hasDock
              ? `${panels.dock.hidden ? "Show" : "Hide"} the dock (Ctrl+J)`
              : "This view has no dock: not yet available"
          }
          {...(hasDock ? {} : { "aria-disabled": true })}
          onClick={() => hasDock && togglePanel("dock")}
        >
          <Icon name="panel-right" />
        </button>
        <ThemeMenu />
      </div>
    </header>
  );
}
