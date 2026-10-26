import { useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { togglePanel, usePanels } from "./panels";

/** The element a view drew for a panel, found again whenever the view re-draws its panels. */
function useTarget(selector: string, hasDock: boolean): Element | null {
  const [target, setTarget] = useState<Element | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a view change (hasDock) is the reason to look again
  useLayoutEffect(() => {
    const root = document.querySelector(".workbench");
    const find = () => setTarget(document.querySelector(selector));
    find();
    if (!root) return;
    const observer = new MutationObserver(find);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [selector, hasDock]);
  return target;
}

const COPY = { name: "dock", key: "Ctrl+J", icon: "panel-right" } as const;

function Button({ hidden }: { hidden: boolean }) {
  const { name, key, icon } = COPY;
  const verb = hidden ? "Show" : "Hide";
  return (
    <button
      className="btn btn-ghost btn-icon btn-sm panel-toggle"
      type="button"
      aria-label={`${verb} ${name}`}
      title={`${verb} the ${name} (${key})`}
      onClick={() => togglePanel("dock")}
    >
      <Icon name={icon} />
    </button>
  );
}

/**
 * The dock has a button at the right end of its tab strip; a hidden dock leaves a slim strip at its
 * edge with the button that brings it back. The side panel has none: as in VS Code, pressing the
 * activity that is already open hides it and shows it again (ui/ActivityBar.tsx).
 */
export function PanelToggles({ hasDock }: { hasDock: boolean }) {
  const panels = usePanels();
  const dockHead = useTarget(".dock .tabbar, .dock", hasDock);
  return (
    <>
      {hasDock &&
        dockHead &&
        !panels.dock.hidden &&
        createPortal(<Button hidden={false} />, dockHead, "dock")}
      {hasDock && panels.dock.hidden && (
        <div className="panel-strip panel-strip-dock">
          <Button hidden />
        </div>
      )}
    </>
  );
}
