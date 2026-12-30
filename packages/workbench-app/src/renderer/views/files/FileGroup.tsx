import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { Icon } from "../../ui/Icon";
import { MenuButton, type MenuPoint, type MenuRow } from "../../ui/Menu";
import { tipNow } from "../../ui/own-keys";
import { PickFile } from "../../ui/PickFile";
import { TabPanel } from "../../ui/Tabs";
import { viewerFor } from "../../viewers";
import { askRow } from "../../viewers/shared/askRow";
import { ModeSwitch } from "../../viewers/shared/ModeSwitch";
import type { GoTo, HostApi, LiveContributions } from "../../viewers/types";
import type { Against } from "./Compare";
import { type Asking, CheckActions, CheckPage } from "./check/CheckPage";
import type { CheckState } from "./check/useCheck";
import type { DocumentStore } from "./documents";
import { FileViewer } from "./FileViewer";
import type { Group, GroupId } from "./file-groups";
import {
  hostRows,
  placeName,
  placeOf,
  placeRows,
  plainRows,
  type TabActions,
  tabRows,
  tasksOf,
} from "./menus";
import { OpenFiles, tabName } from "./OpenFiles";
import { checkedBy, isFileTab, versionIn } from "./page-tab";
import { baseName } from "./types";
import { useFile } from "./useFile";
import { VersionPage } from "./version/VersionPage";

/** The ids of the tabs of a group and of their panel: the same file can be open in both. */
export const tabsPrefix = (id: GroupId): string => (id === "one" ? "files" : "files-side");

/** A file as it is open: its buffer, the viewer it opens with, and what that says of it before its code has loaded. */
export function useOpenFile(documents: DocumentStore, path: string | undefined) {
  const { document, error } = useFile(documents, path);
  const viewer = document === undefined ? undefined : viewerFor(document.format, document.viewer);
  const described = viewer && document ? viewer.describe(document) : undefined;
  return { document, error, viewer, described };
}

/** A file whose text is compared, and with what. */
export interface Compared {
  readonly path: string;
  readonly with: Against;
}

/** What the page around the groups does for the checks that are open in them. */
export interface CheckActs {
  of(path: string): CheckState;
  ask(path: string, asking: Asking): void;
  leaveFor: HostApi["leaveFor"];
  /** Says something in the status bar. */
  say(words: string): void;
}

/** The open files of one group: its row of tabs with what the open file can do, and the viewer (files-shell.js). */
export function FileGroup({
  group: { id, tabs, active },
  documents,
  host,
  isCurrent,
  live,
  actions,
  checks,
  goTo,
  onSelect,
  onMenu,
  onAsk,
  compared,
  onCompare,
}: {
  group: Group;
  documents: DocumentStore;
  host: HostApi;
  /** It is the side that the person works in. */
  isCurrent: boolean;
  /** What its viewer adds to the row of the tabs. */
  live: LiveContributions | undefined;
  actions: TabActions;
  checks: CheckActs;
  goTo: { readonly path: string; readonly at: GoTo } | undefined;
  onSelect(path: string): void;
  onMenu(menu: {
    label: string;
    rows: readonly MenuRow[];
    at: MenuPoint;
    opener: HTMLElement;
  }): void;
  onAsk(path: string, task: string | undefined): void;
  /** The file whose text is compared, and with what. */
  compared: Compared | undefined;
  onCompare(compared: Compared | undefined): void;
}) {
  const { t } = useLingui();
  /** The tab on screen is the check of this manuscript, and not a file. */
  const checked = checkedBy(active);
  const version = versionIn(active);
  const {
    document: doc,
    error,
    viewer,
  } = useOpenFile(documents, active !== undefined && isFileTab(active) ? active : undefined);
  /** The files whose rule could not be followed, and the person knows. */
  const [rulesSeen, setRulesSeen] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState(false);
  if (active === undefined) return null;

  const compare = (against: Against | undefined) =>
    onCompare(against === undefined ? undefined : { path: active, with: against });
  const compareRow: MenuRow = {
    label: t`Compare with`,
    ...(doc?.text === undefined
      ? { reason: t`This file is not open as a text that can be changed.` }
      : {
          sub: [
            {
              label: t`What is saved`,
              ...(doc.dirty ? { run: () => compare("disk") } : { reason: t`Everything is saved.` }),
            },
            { label: t`The last snapshot`, run: () => compare("snapshot") },
            ...(doc.read.format === "csv"
              ? [{ label: t`The file as it came`, run: () => compare("came") }]
              : []),
            { label: t`Another file…`, run: () => setPicking(true) },
          ],
        }),
  };
  const own = { ...hostRows(active, actions), compare: compareRow };
  const moreRows = (): readonly MenuRow[] =>
    live?.menu?.rows(own) ??
    plainRows(
      own,
      [],
      askRow(tasksOf(active), (task) => onAsk(active, task)),
    );
  // A script is a text here, which is also run in Analysis (ADR-0073 decision 2).
  const workspace = viewer?.workspace ?? (/\.py$/i.test(active) ? placeOf(active) : undefined);
  const place = workspace === undefined ? "" : placeName(workspace);
  const canSave = doc?.dirty === true && live?.savesItself !== true;
  const prefix = tabsPrefix(id);
  const check = checked === undefined ? undefined : checks.of(checked);
  const askCheck = (asking: Asking) => checked !== undefined && checks.ask(checked, asking);
  return (
    <>
      <div className="tabbar fx-head">
        <OpenFiles
          prefix={prefix}
          paths={tabs}
          active={active}
          dirty={(path) => documents.state(path).document?.dirty === true}
          onSelect={onSelect}
          onClose={actions.close}
          onMenu={({ path, x, y, opener }) =>
            onMenu({
              label: tabName(path),
              rows: (isFileTab(path) ? tabRows : placeRows)(
                path,
                { alone: tabs.length === 1, last: tabs.at(-1) === path },
                actions,
              ),
              at: { x, y },
              opener,
            })
          }
        />
        <div className="tabbar-end">
          {check !== undefined ? (
            <CheckActions state={check} onAsk={askCheck} />
          ) : version !== undefined ? undefined : (
            <>
              <ModeSwitch modes={live?.modes} />
              {workspace !== undefined && placeOf(active) === workspace && (
                <button
                  className="btn btn-sm"
                  type="button"
                  onClick={() => actions.leaveTo(workspace, active)}
                >
                  {t`Open in ${place}`}
                </button>
              )}
              {canSave && (
                <button
                  className="btn btn-sm"
                  type="button"
                  title={tipNow(t`Save (Ctrl+S)`)}
                  disabled={doc?.saving}
                  onClick={() => void doc?.save()}
                >
                  <Trans>Save</Trans>
                </button>
              )}
              {live?.toolbar}
              <MenuButton
                commands={isCurrent ? t`This file` : undefined}
                align="start"
                className="btn btn-sm btn-ghost btn-icon"
                name={live?.menu?.name ?? t`More for this file`}
                title={t`More`}
                label={live?.menu?.name ?? t`More for this file`}
                rows={moreRows}
              >
                <Icon name="more" />
              </MenuButton>
            </>
          )}
        </div>
      </div>
      <TabPanel
        prefix={prefix}
        id={active}
        className={compared?.path === active ? "tab-fill is-comparing" : "tab-fill"}
        focusable={!viewer?.scrolls}
      >
        {check !== undefined ? (
          <CheckPage
            key={active}
            state={check}
            leaveFor={checks.leaveFor}
            onAsk={askCheck}
            onPick={(finding) => {
              check.update({ picked: finding.id });
              host.showDock("details");
            }}
            onSay={checks.say}
          />
        ) : version !== undefined ? (
          <VersionPage key={active} version={version} onOpen={() => host.openAt(version.path)} />
        ) : (
          <FileViewer
            key={active}
            path={active}
            document={doc}
            viewer={viewer}
            host={host}
            error={error}
            goTo={goTo?.path === active ? goTo.at : undefined}
            comparing={compared?.path === active ? compared.with : undefined}
            onCompare={compare}
            ruleSeen={rulesSeen.has(active)}
            onRule={() => actions.always(active)}
            onSaveCopy={() => actions.saveCopy(active)}
            onDeleteKept={() => actions.removeKept(active)}
            onRuleSeen={() => setRulesSeen(new Set([...rulesSeen, active]))}
          />
        )}
      </TabPanel>
      {picking && (
        <PickFile
          title={t`Compare with another file`}
          action={t`Compare`}
          without={active}
          onPick={(path) => {
            setPicking(false);
            compare({ path });
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </>
  );
}
