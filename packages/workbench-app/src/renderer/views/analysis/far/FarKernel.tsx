import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useRef, useState } from "react";
import { useBridge, useRequest } from "../../../bridge/bridge";
import type { KernelInfo } from "../../../outputs/types";
import { Asking } from "../../../ui/Asking";
import { clock } from "../../../ui/when";
import { type QueueAsks, QueueFields, useQueueAsks } from "../../computers/QueueFields";
import { whyWaits } from "../../computers/words";
import { idleTime } from "../../notebook/words";
import type { DocumentKind } from "../kinds";
import { NoticeLine } from "../Notice";
import type { Folder } from "./useFarFolders";

/** Where a notebook is when it is not of the project: what its view needs of that place. */
export interface Elsewhere {
  readonly folder: Folder;
  /** The bridge of the project, whose agent works here too. */
  readonly project: WorkbenchBridge;
  /** The id of the panel that its tab shows. */
  readonly panel: string;
  /** What is under the cells: what was run there, and the terminal. */
  readonly under: ReactNode;
  onTerminal(): void;
}

/**
 * What the kernels of a folder ask of the queue of its computer (notebook.html#far-start): it is asked before the first one
 * starts, and kept for the folder. `ready` resolves false when the person does not want to start.
 */
export function useFarKernel(
  elsewhere: Pick<Elsewhere, "folder"> | undefined,
  kernel: KernelInfo | undefined,
  changed: () => Promise<void>,
) {
  const bridge = useBridge();
  const id = elsewhere?.folder.id;
  const session = useRequest("folders.session", id === undefined ? null : { id });
  const [open, setOpen] = useState<"start" | "change">();
  const waiting = useRef<(go: boolean) => void>(undefined);
  const needs = kernel?.asksFirst === true && session.data?.asks === undefined;
  const latest = useRef(needs);
  latest.current = needs;
  const settle = (go: boolean) => {
    setOpen(undefined);
    waiting.current?.(go);
    waiting.current = undefined;
  };
  return {
    ready: (): Promise<boolean> => {
      if (!latest.current) return Promise.resolve(true);
      waiting.current?.(false);
      setOpen("start");
      return new Promise((resolve) => {
        waiting.current = resolve;
      });
    },
    /** Asks for something else from the next start; nothing where there is no queue. */
    change: session.data?.queued === true ? () => setOpen("change") : undefined,
    dialog:
      open === undefined || elsewhere === undefined || session.data === undefined ? null : (
        <AsksDialog
          folder={elsewhere.folder}
          start={open === "start"}
          idle={idleTime(kernel?.idleSeconds ?? 1800)}
          now={session.data.asks}
          onGo={async (asks) => {
            await bridge.request("folders.sessionAsks", { id: elsewhere.folder.id, asks });
            latest.current = false;
            session.reload();
            await changed();
            settle(true);
          }}
          onCancel={() => settle(false)}
        />
      ),
  };
}

function AsksDialog({
  folder,
  start,
  idle,
  now,
  onGo,
  onCancel,
}: {
  folder: Folder;
  /** A run waits for the answer. */
  start: boolean;
  idle: string;
  now: QueueAsks | undefined;
  onGo(asks: QueueAsks): Promise<void>;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const computers = useRequest("computers.list", {});
  const far = useQueueAsks(
    computers.data?.computers.find(({ computer }) => computer.name === folder.computer)?.computer,
    now,
  );
  const { computer, path } = folder;
  return (
    <Asking
      title={start ? t`Start Python on ${computer}` : t`What Python asks for on ${computer}`}
      note={
        start
          ? t`It waits in the queue and runs in ${path}, until you stop it or after ${idle} without use. This is kept for this folder.`
          : t`It is for this folder, from the next start.`
      }
      go={start ? t`Start and run` : t`Save`}
      blocked={far.queue === undefined}
      look="an-dialog"
      onCancel={onCancel}
      onGo={async () => far.asks !== undefined && onGo(far.asks)}
    >
      <QueueFields far={far} gpus />
    </Asking>
  );
}

/** What a kernel of there says above the cells (notebook.html#far-waiting, #far-silent, #far-no-python); nothing while all goes well. */
export function FarNotice({
  of,
  kernel,
  onStop,
  onTerminal,
}: {
  of: DocumentKind;
  kernel: KernelInfo;
  /** It does not wait any more. */
  onStop(): void;
  onTerminal(): void;
}): ReactNode {
  const { t } = useLingui();
  const { computer, waitsFor, awaySince, missingPackage } = kernel;
  if (missingPackage !== undefined)
    return (
      <NoticeLine
        of={of}
        icon="alert"
        look=" is-warn"
        title={t`Python of ${computer} cannot run this yet`}
        actions={
          <button className="btn btn-sm" type="button" onClick={onTerminal}>
            <Trans>Open a terminal</Trans>
          </button>
        }
      >
        <p>
          <Trans>
            It does not have {missingPackage}. Add it there in a terminal, with the same modules
            loaded:
          </Trans>
        </p>
        <pre className="out-text">{`python3 -m pip install --user ${missingPackage}`}</pre>
      </NoticeLine>
    );
  if (awaySince !== undefined) {
    const since = clock(new Date(awaySince));
    return (
      <NoticeLine
        of={of}
        icon="alert"
        look=" is-warn"
        title={t`${computer} does not answer since ${since}`}
      >
        <p>
          <Trans>Python goes on there. What it prints comes when the computer answers again.</Trans>
        </p>
      </NoticeLine>
    );
  }
  // With no reason yet it was just sent, or it begins at once.
  if ((waitsFor ?? "") === "") return null;
  return (
    <NoticeLine
      of={of}
      icon="clock"
      title={t`Python waits for its turn on ${computer}`}
      actions={
        <button className="btn btn-sm" type="button" onClick={onStop}>
          <Trans>Do not wait</Trans>
        </button>
      }
    >
      <p>
        {whyWaits(waitsFor ?? "")} <Trans>It runs when it starts; you can go on writing.</Trans>
      </p>
    </NoticeLine>
  );
}
