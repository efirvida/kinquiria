import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import type { Route } from "../../route";
import type { IconName } from "../../ui/Icon";

export type SettingsPage = Extract<Route, `settings-${string}`>;

export interface SettingsSection {
  readonly page: SettingsPage;
  readonly name: MessageDescriptor;
  readonly icon: IconName;
  /** What the search finds on the page: the words, and the place they lead to. */
  readonly found: readonly (readonly [MessageDescriptor, string])[];
  /** No project can have its own value of anything here. */
  readonly computer?: boolean;
  /** Each project has its own, and there is none for all of them. */
  readonly project?: boolean;
}

/** The pages of Settings and what the search knows of each (settings-nav.js). Only what the pages have is listed. */
export const SECTIONS: readonly SettingsSection[] = [
  {
    page: "settings-models",
    name: msg`Agent and models`,
    icon: "bot",
    found: [
      [msg`Model providers`, "providers"],
      [msg`Connect a provider`, "connect"],
      [msg`Model and thinking`, "model"],
      [msg`Usage and cost this month`, "usage"],
      [msg`Models for each kind of work`, "kinds"],
      [msg`Highest thinking level`, "ceiling"],
      [msg`Models of reviewers and judges`, "kind-reviewing"],
      [msg`Find more providers (plugins)`, "plugins"],
      [msg`Work from another program`, "outside"],
      [msg`Claude Code, Codex, OpenCode (MCP)`, "outside"],
    ],
  },
  {
    page: "settings-project",
    name: msg`About the project`,
    icon: "folder",
    project: true,
    found: [
      [msg`Title and description of the project`, "about"],
      [msg`Rules for the agent`, "rules"],
      [msg`How the texts are written: style, voice, journal`, "written"],
      [msg`What each library is for`, "libraries"],
      [msg`Languages of the project`, "details"],
      [msg`Citation style`, "details"],
    ],
  },
  {
    page: "settings-sources",
    name: msg`Library and sources`,
    icon: "library",
    found: [
      [msg`Search services and their keys`, "services"],
      [msg`Complete new references automatically`, "new-refs"],
      [msg`Check for retractions every month`, "retractions"],
      [msg`Contact email`, "contact"],
      [msg`Search index`, "index"],
      [msg`Search by meaning`, "index"],
      [msg`Terms and limits of each service`, "terms"],
      [msg`Publisher rules`, "publishers"],
    ],
  },
  {
    page: "settings-notebooks",
    name: msg`Notebooks and environments`,
    icon: "notebook",
    found: [
      [msg`Environments`, "environments"],
      [msg({ message: "pixi" }), "environments"],
      [msg`Other computers`, "computers"],
      [msg({ message: "Slurm" }), "computers"],
      [msg({ message: "Google Colab" }), "computers"],
      [msg`Keep this project on this computer`, "computers"],
      [msg`Stop an idle kernel`, "limits"],
      [msg`Time limit for a cell`, "limits"],
      [msg`Mirror for the packages`, "mirror"],
    ],
  },
  {
    page: "settings-latex",
    name: msg`Writing`,
    icon: "pencil",
    found: [
      [msg({ message: "LaTeX" }), "pdf"],
      [msg`Engine`, "pdf"],
      [msg`Suggestions while you write`, "suggestions"],
      [msg`Grammar and spelling`, "grammar"],
      [msg`Dictionary`, "grammar"],
      [msg`Help with the language`, "language-help"],
      [msg`Your name`, "signing"],
      [msg`Keyboard: change the keys`, "keys"],
    ],
  },
  {
    page: "settings-appearance",
    name: msg`Appearance`,
    icon: "palette",
    computer: true,
    found: [
      [msg`Language of the interface`, "language"],
      [msg`Theme`, "theme"],
      [msg`Side bar`, "side-bar"],
      [msg`Interface size`, "size"],
      [msg`Editor font size`, "font"],
      [msg`Editor colour scheme`, "scheme"],
      [msg`More colour schemes`, "more-schemes"],
    ],
  },
  {
    page: "settings-notifications",
    name: msg`Notifications`,
    icon: "bell",
    found: [
      [msg`What each kind does`, "kinds"],
      [msg`Quiet hours`, "quiet"],
      [msg`Sounds`, "channels"],
      [msg`Long tasks`, "long-tasks"],
    ],
  },
  {
    page: "settings-permissions",
    name: msg`Permissions`,
    icon: "shield-check",
    found: [
      [msg`Isolation of the agent’s commands`, "isolation"],
      [msg`What always asks`, "asks"],
      [msg`Remembered answers`, "remembered"],
    ],
  },
  {
    page: "settings-about",
    name: msg`About`,
    icon: "info",
    computer: true,
    found: [
      [msg`Version`, "version"],
      [msg`Installed tools`, "tools"],
      [msg`Disk use`, "disk"],
      [msg`Licences`, "licences"],
    ],
  },
];

/** What there is to set: with no project open, nothing of one. */
export const sectionsOf = (closed: boolean): readonly SettingsSection[] =>
  closed ? SECTIONS.filter(({ project }) => project !== true) : SECTIONS;

/** The section a route shows; `#/settings` alone is the first. */
export const sectionOf = (route: Route, closed: boolean): SettingsSection =>
  sectionsOf(closed).find(({ page }) => page === route) ?? (SECTIONS[0] as SettingsSection);
