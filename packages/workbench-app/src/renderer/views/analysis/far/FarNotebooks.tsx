import type { WorkbenchBridge } from "@kinquiria/workbench-server/protocol";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { BridgeProvider, useBridge } from "../../../bridge/bridge";
import { type NotebookSession, useNotebooks } from "../../notebook/useNotebookSession";
import { farNotebookBridge, ownPath } from "./far-bridge";

interface Kept {
  readonly session: NotebookSession;
  readonly bridge: WorkbenchBridge;
}
const Context = createContext<Kept | undefined>(undefined);

/**
 * The open notebooks of the folders of other computers, with their runs. They are kept above the view, as those of the project
 * are: what runs there goes on writing in them while the person is in another place.
 */
export function FarNotebooks({ children }: { children: ReactNode }) {
  const own = useBridge();
  const bridge = useMemo(() => farNotebookBridge(own), [own]);
  return (
    <BridgeProvider value={bridge}>
      <Keeper own={own} bridge={bridge}>
        {children}
      </Keeper>
    </BridgeProvider>
  );
}

/** They have no form for an environment: what runs there has the one of there. */
const propose = () => undefined;

function Keeper({
  own,
  bridge,
  children,
}: {
  own: WorkbenchBridge;
  bridge: WorkbenchBridge;
  children: ReactNode;
}) {
  const { doc, runs } = useNotebooks(false, undefined, ownPath);
  return (
    <Context.Provider value={{ session: { doc, runs, propose }, bridge }}>
      <BridgeProvider value={own}>{children}</BridgeProvider>
    </Context.Provider>
  );
}

export function useFarNotebooks(): Kept {
  const kept = useContext(Context);
  if (kept === undefined) throw new Error("render inside <FarNotebooks>");
  return kept;
}
