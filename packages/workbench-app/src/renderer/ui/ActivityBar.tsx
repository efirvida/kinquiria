import { HREF, type Route } from "../route";
import { Icon, type IconName } from "./Icon";
import { togglePanel, usePanels } from "./panels";

interface Entry {
  label: string;
  icon: IconName;
  /** Absent: the view is not built, so the entry is drawn but is not a link. */
  route?: Route;
  active?: readonly Route[];
}

const ENTRIES: readonly Entry[] = [
  { label: "Agent", icon: "sparkle", route: "agent" },
  { label: "Files", icon: "folder", route: "files" },
  { label: "Manuscripts", icon: "file-text", route: "manuscript" },
  {
    label: "Library",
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
      "vocabulary-map",
      "imports",
      "reader",
    ],
  },
  { label: "Maps and notes", icon: "network", route: "map" },
  { label: "Notebooks", icon: "notebook", route: "notebook" },
  { label: "Ledger", icon: "list-checks" },
  { label: "Environments", icon: "box", route: "environments" },
];
const SETTINGS: Entry = {
  label: "Settings",
  icon: "sliders",
  route: "settings",
  active: [
    "settings",
    "settings-models",
    "settings-providers",
    "settings-sources",
    "settings-tools",
    "settings-notifications",
  ],
};

function Item({ entry, route }: { entry: Entry; route: Route }) {
  const panels = usePanels();
  if (entry.route === undefined) {
    return (
      // The mockups draw every entry as a link; one that is not built keeps that role, unreachable by href.
      // biome-ignore lint/a11y/useValidAnchor: an unbuilt destination keeps the mockup's link role
      <a
        className="act"
        role="link"
        tabIndex={0}
        aria-disabled="true"
        aria-label={entry.label}
        title={`${entry.label}: not yet available`}
      >
        <Icon name={entry.icon} size="lg" />
      </a>
    );
  }
  const current = (entry.active ?? [entry.route]).includes(route);
  return (
    <a
      className="act"
      href={HREF[entry.route]}
      aria-label={entry.label}
      title={entry.label}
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
    </a>
  );
}

export function ActivityBar({ route }: { route: Route }) {
  return (
    <nav className="activitybar" aria-label="Activities">
      {ENTRIES.map((entry) => (
        <Item key={entry.label} entry={entry} route={route} />
      ))}
      <span className="spacer" />
      <Item entry={SETTINGS} route={route} />
    </nav>
  );
}
