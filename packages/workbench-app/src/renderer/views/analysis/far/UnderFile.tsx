import { Trans, useLingui } from "@lingui/react/macro";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { Icon } from "../../../ui/Icon";
import { TabPanel, Tabs } from "../../../ui/Tabs";
import { FarRuns, type useFarRuns } from "./FarRuns";
import { FarTerminal } from "./FarTerminal";
import type { FarSession } from "./useFarFolders";

const TABS = "under";

/** What is under the file (analysis-folder.html#terminal): what was run, the terminal, or both with a tab for each. */
export function UnderFile({
  session,
  runs,
  onFailure,
}: {
  session: FarSession;
  runs: ReturnType<typeof useFarRuns>;
  onFailure(said: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { folder, terminal, setTerminal } = session;
  const ran = runs.chosen !== undefined;
  if (terminal === undefined)
    return ran ? (
      <section className="fr-runs" aria-label={t`Runs`}>
        <FarRuns folder={folder} far={runs} />
      </section>
    ) : null;
  const shown = terminal === "shown" || !ran ? "terminal" : "runs";
  return (
    <section className="fr-runs has-tabs" aria-label={t`Runs and terminal`}>
      <div className="fr-tabs">
        <Tabs
          prefix={TABS}
          label={t`Under the file`}
          look="flat"
          tabs={[
            ...(ran ? [{ id: "runs" as const, label: t`Runs` }] : []),
            { id: "terminal" as const, label: t`Terminal` },
          ]}
          selected={shown}
          onSelect={(id) => setTerminal(id === "terminal" ? "shown" : "behind")}
        />
        {shown === "terminal" && (
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`End the terminal`}
            title={t`End the terminal`}
            onClick={() => {
              setTerminal(undefined);
              bridge
                .request("folders.hangup", { id: folder.id })
                .catch((error: unknown) => onFailure(messageOf(error)));
            }}
          >
            <Icon name="x" />
          </button>
        )}
      </div>
      <TabPanel prefix={TABS} id={shown} className="fr-panel" focusable={false}>
        {shown === "terminal" ? (
          <FarTerminal folder={folder} />
        ) : (
          <FarRuns folder={folder} far={runs} />
        )}
      </TabPanel>
    </section>
  );
}

/** Opens the terminal of the folder, under its name (analysis-folder.html). */
export function TerminalButton({ onOpen }: { onOpen(): void }) {
  const { t } = useLingui();
  return (
    <button
      className="an-place an-mods"
      type="button"
      title={t`Open a terminal in this folder (Ctrl+\`)`}
      onClick={onOpen}
    >
      <Icon name="terminal" />
      <span className="label">
        <Trans>Terminal</Trans>
      </span>
    </button>
  );
}
