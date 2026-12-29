import { Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { messageOf, useBridge } from "../../../bridge/bridge";
import { Icon } from "../../../ui/Icon";
import { TabPanel, Tabs } from "../../../ui/Tabs";
import { FarRuns, type useFarRuns } from "./FarRuns";
import { FarTerminal } from "./FarTerminal";
import type { FarSession } from "./useFarFolders";

const TABS = "under";

type Part = "console" | "runs" | "terminal";

/**
 * What is under the file (analysis-folder.html#terminal, analysis.html#far-tabs): the console of a script, what was run, the terminal,
 * and with more than one a tab for each.
 */
export function UnderFile({
  session,
  runs,
  console,
  onFailure,
}: {
  session: FarSession;
  runs: ReturnType<typeof useFarRuns>;
  /** The console of the script on the screen. */
  console?: ReactNode;
  onFailure(said: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { folder, terminal, setTerminal, front, setFront } = session;
  const words: Readonly<Record<Part, string>> = {
    console: t`Console`,
    runs: t`Runs`,
    terminal: t`Terminal`,
  };
  const there: readonly Part[] = [
    ...(console === undefined ? [] : ["console" as const]),
    ...(runs.chosen === undefined ? [] : ["runs" as const]),
    ...(terminal === undefined ? [] : ["terminal" as const]),
  ];
  const [first] = there;
  if (first === undefined) return null;
  const list = <FarRuns folder={folder} far={runs} />;
  if (there.length === 1 && first === "console") return console;
  if (there.length === 1 && first === "runs")
    return (
      <section className="fr-runs" aria-label={t`Runs`}>
        {list}
      </section>
    );
  const wanted: Part = terminal === "shown" ? "terminal" : front;
  const shown = there.includes(wanted) ? wanted : first;
  return (
    <section
      className="fr-runs has-tabs"
      aria-label={console === undefined ? t`Runs and terminal` : t`Under the file`}
    >
      <div className="fr-tabs">
        <Tabs
          prefix={TABS}
          label={t`Under the file`}
          look="flat"
          tabs={there.map((id) => ({ id, label: words[id] }))}
          selected={shown}
          onSelect={(id) => {
            if (terminal !== undefined) setTerminal(id === "terminal" ? "shown" : "behind");
            if (id !== "terminal") setFront(id);
          }}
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
        {shown === "terminal" ? <FarTerminal folder={folder} /> : shown === "runs" ? list : console}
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
