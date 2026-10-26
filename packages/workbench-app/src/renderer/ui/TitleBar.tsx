import { PRODUCT_NAME } from "../product";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import { ThemeMenu } from "./ThemeMenu";
import { unavailable } from "./Unavailable";

/**
 * The mockups' title bar. What the server cannot do yet (switching project, the command palette,
 * notifications) is drawn and disabled with its reason, never left out.
 */
export function TitleBar({ projectName }: { projectName?: string | undefined }) {
  return (
    <header className="titlebar">
      <div className="titlebar-start">
        <span className="mark-link">
          <Mark />
        </span>
        <span className="lockup">
          <span className="b">{PRODUCT_NAME}</span>
        </span>
        {projectName !== undefined && (
          <button className="project-switch" type="button" {...unavailable("Switching project")}>
            {projectName} <Icon name="chevron-down" size="sm" />
          </button>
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
          aria-label="Notifications: not yet available"
          aria-disabled="true"
          title="Notifications: not yet available"
        >
          <Icon name="bell" />
        </button>
        <ThemeMenu />
      </div>
    </header>
  );
}
