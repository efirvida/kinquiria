// biome-ignore-all lint/a11y/useAriaPropsSupportedByRole: the address and the role are in the spread attributes
// biome-ignore-all lint/a11y/useValidAnchor: a link that has no address in the browser mode keeps its role
import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { PRODUCT_NAME } from "../product";
import { HelpButton } from "./HelpButton";
import { Icon } from "./Icon";
import { Mark } from "./Mark";
import { ThemeMenu } from "./ThemeMenu";

const MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

/** The title bar: the project, the search box and what waits for the person. */
export function TitleBar({
  projectName,
  onSwitch,
  onSearch,
  bell,
}: {
  projectName?: string | undefined;
  /** Leaves for the welcome screen; the browser mode has one project and no such screen. */
  onSwitch?: (() => void) | undefined;
  /** Absent while no project is open: there is nothing to search. */
  onSearch?: ((opener: HTMLElement) => void) | undefined;
  /** Absent while no project is open. */
  bell?: ReactNode;
}) {
  const { t } = useLingui();
  // In the browser there is one project and no welcome screen: the links stay, without an address, and say why.
  const to = (title: string) =>
    onSwitch === undefined
      ? {
          role: "link",
          tabIndex: 0,
          "aria-disabled": true,
          title: t`${title}: only in the desktop application`,
        }
      : {
          href: "#/welcome",
          title,
          onClick: (event: React.MouseEvent) => {
            event.preventDefault();
            onSwitch();
          },
        };
  return (
    <header className="titlebar">
      <div className="titlebar-start">
        <a className="mark-link" aria-label={t`Welcome screen`} {...to(t`Welcome screen`)}>
          <Mark />
        </a>
        <span className="lockup">
          <span className="b">{PRODUCT_NAME}</span>
        </span>
        {projectName !== undefined && (
          <a className="project-switch" {...to(t`Switch project`)}>
            {projectName} <Icon name="chevron-down" size="sm" />
          </a>
        )}
      </div>
      <button
        className="palette-trigger"
        type="button"
        aria-disabled={onSearch === undefined || undefined}
        title={
          onSearch === undefined
            ? t`Search and commands: open a project first`
            : t`Search and commands`
        }
        onClick={(event) => onSearch?.(event.currentTarget)}
      >
        <Icon name="search" />
        <span className="grow">
          <Trans>Search everything</Trans>
        </span>
        <kbd>{MAC ? "⌘K" : "Ctrl K"}</kbd>
      </button>
      <div className="titlebar-end">
        {bell}
        <HelpButton />
        <ThemeMenu />
      </div>
    </header>
  );
}
