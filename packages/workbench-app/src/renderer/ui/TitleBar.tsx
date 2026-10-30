// biome-ignore-all lint/a11y/useValidAnchor: an unbuilt destination keeps the mockup's link role, with no address to follow
import { PRODUCT_NAME } from "../product";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import { ThemeMenu } from "./ThemeMenu";
import { unavailable } from "./Unavailable";

/**
 * The mockups' title bar. What the server cannot do yet (the welcome screen, switching project,
 * the command palette, notifications) is drawn as the mockup draws it and disabled with its
 * reason, never left out. The two links keep their link role, with no address to follow.
 */
export function TitleBar({
  projectName,
  onSwitch,
}: {
  projectName?: string | undefined;
  onSwitch?: (() => void) | undefined;
}) {
  return (
    <header className="titlebar">
      <div className="titlebar-start">
        <a
          className="mark-link"
          role="link"
          tabIndex={0}
          aria-label="Welcome screen"
          {...(onSwitch
            ? {
                href: "#/welcome",
                title: "Welcome screen",
                onClick: (event: React.MouseEvent) => {
                  event.preventDefault();
                  onSwitch();
                },
              }
            : unavailable("Welcome screen"))}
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
            {...(onSwitch
              ? {
                  href: "#/welcome",
                  title: "Switch project",
                  onClick: (event: React.MouseEvent) => {
                    event.preventDefault();
                    onSwitch();
                  },
                }
              : unavailable("Switching project"))}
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
        <ThemeMenu />
      </div>
    </header>
  );
}
