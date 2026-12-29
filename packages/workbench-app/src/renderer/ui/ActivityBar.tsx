import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useSyncExternalStore } from "react";
import { getAppearance, subscribeAppearance } from "../appearance/appearance";
import { HREF, type Route } from "../route";
import { Icon, type IconName } from "./Icon";
import { togglePanel, usePanels } from "./panels";

interface Entry {
  label: MessageDescriptor;
  icon: IconName;
  route: Route;
  active?: readonly Route[];
}

// Six places and Settings (ADR-0075 decision 3). Environments opens from Analysis and from Settings.
const ENTRIES: readonly Entry[] = [
  { label: msg`Agent`, icon: "sparkle", route: "agent" },
  { label: msg`Files`, icon: "folder", route: "files" },
  {
    label: msg`Library`,
    icon: "library",
    route: "library",
    active: [
      "library",
      "bibliometrics",
      "manage",
      "import",
      "discover",
      "keywords",
      "review-queue",
      "taxonomy",
      "theme",
      "vocabulary-map",
      "imports",
      "systematic",
      "reader",
    ],
  },
  { label: msg`Notes`, icon: "network", route: "notes", active: ["notes", "map"] },
  {
    label: msg`Analysis`,
    icon: "bar-chart",
    route: "notebook",
    active: ["notebook", "environments", "computers", "kept-results", "deposit"],
  },
  { label: msg`Claims`, icon: "list-checks", route: "ledger" },
];
const SETTINGS: Entry = {
  label: msg`Settings`,
  icon: "sliders",
  route: "settings",
  active: [
    "settings",
    "settings-models",
    "settings-project",
    "settings-sources",
    "settings-notebooks",
    "settings-latex",
    "settings-appearance",
    "settings-notifications",
    "settings-permissions",
    "settings-about",
  ],
};

function Item({
  entry,
  route,
  closed,
  href = HREF[entry.route],
}: {
  entry: Entry;
  route: Route;
  closed?: boolean;
  href?: string;
}) {
  const { i18n, t } = useLingui();
  const panels = usePanels();
  const current = (entry.active ?? [entry.route]).includes(route);
  const label = i18n._(entry.label);
  if (closed)
    return (
      // biome-ignore lint/a11y/useValidAnchor: a place that cannot open now keeps its role and says why.
      <a
        className="act"
        role="link"
        tabIndex={0}
        aria-disabled="true"
        aria-label={label}
        title={t`${label}: open a project first`}
      >
        <Icon name={entry.icon} size="lg" />
        <span className="act-name" aria-hidden="true">
          {label}
        </span>
      </a>
    );
  return (
    <a
      className="act"
      href={href}
      aria-label={label}
      title={label}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        // As in VS Code: the open activity hides the side panel and shows it again; another one shows it.
        if (current) {
          event.preventDefault();
          togglePanel("side");
        } else if (panels.side.hidden) togglePanel("side", false);
      }}
    >
      <Icon name={entry.icon} size="lg" />
      <span className="act-name" aria-hidden="true">
        {label}
      </span>
    </a>
  );
}

/** `closed`: no project is open, so only Settings can be shown (it was opened from Welcome). */
export function ActivityBar({
  route,
  closed = false,
  files = "files",
}: {
  route: Route;
  closed?: boolean;
  /** Where Files leads: a project with nothing in it has its beginning there. */
  files?: "files" | "start";
}) {
  const { t } = useLingui();
  // Icons only, unless the person asks for the names in Settings > Appearance (ADR-0075 decision 4).
  const names = useSyncExternalStore(subscribeAppearance, () => getAppearance().sideNames);
  return (
    <nav className={`activitybar${names ? " has-labels" : ""}`} aria-label={t`Activities`}>
      {ENTRIES.map((entry) => (
        <Item
          key={entry.route}
          entry={entry}
          route={route}
          closed={closed}
          href={HREF[entry.route === "files" ? files : entry.route]}
        />
      ))}
      <span className="spacer" />
      <Item entry={SETTINGS} route={route} />
    </nav>
  );
}
