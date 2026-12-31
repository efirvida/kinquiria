import { useEffect, useRef } from "react";
import { panelId, tabId } from "../../ui/Tabs";
import { type GroupId, groupOf, openIn } from "./file-groups";
import type { FilesSession } from "./useFilesSession";

/** Where a person writes in the panel of a tab: the text, or the cell of the table that has the keys. */
const WRITES =
  '.monaco-editor textarea, .monaco-editor .native-edit-context, [data-cell][tabindex="0"]';

/** The last file that was given the keyboard: only that one goes on waiting for its text. */
let going = 0;

/** Gives the keyboard to the file that is shown now, which may still be being read. Its tab has it until then. */
function goInto(prefix: string, path: string): void {
  const mine = ++going;
  let tries = 0;
  let waiting = false;
  const look = () => {
    if (mine !== going) return;
    const tab = document.getElementById(tabId(prefix, path));
    const on = document.activeElement;
    // Somebody who went elsewhere meanwhile keeps the keyboard. Nobody is anywhere when what had it went away.
    if (waiting && on !== tab && on !== document.body) return;
    const into = document.getElementById(panelId(prefix, path))?.querySelector<HTMLElement>(WRITES);
    if (into != null) return into.focus();
    if (tab !== null) {
      tab.focus();
      waiting = true;
    }
    if (++tries < 40) setTimeout(look, 50);
  };
  setTimeout(look);
}

/**
 * The keys of the tabs, as in VS Code (ADR-0109): Ctrl+Tab goes to the file read before, and to older ones while Ctrl is held;
 * Ctrl+PageUp and Ctrl+PageDown to the one beside; Ctrl+Shift+T opens again the one closed last; Ctrl+N begins a file.
 */
export function useTabKeys(
  session: FilesSession,
  {
    prefixOf,
    openPath,
    newFile,
  }: { prefixOf(group: GroupId): string; openPath(path: string): void; newFile(): void },
): void {
  const { now, history, layout } = session;
  const { active } = groupOf(layout);
  /** The tabs in the order in which they are gone through, while Ctrl is held. */
  const round = useRef<{ readonly order: readonly string[]; at: number }>(undefined);
  useEffect(() => {
    if (active !== undefined && round.current === undefined) history.saw(active);
  }, [active, history]);
  const acts = useRef({ prefixOf, openPath, newFile });
  useEffect(() => {
    acts.current = { prefixOf, openPath, newFile };
  });
  useEffect(() => {
    const show = (path: string | undefined) => {
      if (path === undefined) return;
      acts.current.openPath(path);
      goInto(acts.current.prefixOf(now().current), path);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (document.querySelector('[aria-modal="true"]:not([hidden] *)') !== null) return;
      const key = event.key.toLowerCase();
      const { tabs, active } = groupOf(now());
      const beside = key === "pagedown" ? 1 : key === "pageup" ? -1 : undefined;
      if (key === "tab") {
        if (round.current === undefined) {
          // The one just opened may not have been noted yet.
          if (active !== undefined) history.saw(active);
          round.current = { order: history.latest(tabs), at: 0 };
        }
        const { order, at } = round.current;
        const next = (at + (event.shiftKey ? -1 : 1) + order.length) % Math.max(1, order.length);
        round.current.at = next;
        show(order[next]);
      } else if (beside !== undefined && !event.shiftKey) {
        const at = active === undefined ? 0 : tabs.indexOf(active);
        show(tabs[(at + beside + tabs.length) % Math.max(1, tabs.length)]);
      } else if (key === "t" && event.shiftKey) show(history.reopen(openIn(now())));
      else if (key === "n" && !event.shiftKey) {
        // The name is written now: a file that is still being read does not take the keyboard from it.
        going++;
        acts.current.newFile();
      } else return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (round.current === undefined || (event.key !== "Control" && event.key !== "Meta")) return;
      round.current = undefined;
      const { active } = groupOf(now());
      if (active !== undefined) history.saw(active);
    };
    // Before the editor, which has other uses for some of them.
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [now, history]);
}
