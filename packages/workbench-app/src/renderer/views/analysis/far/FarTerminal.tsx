import "@xterm/xterm/css/xterm.css";
import { Trans, useLingui } from "@lingui/react/macro";
import type { Terminal } from "@xterm/xterm";
import { useEffect, useRef, useState } from "react";
import { activeScheme, getAppearance, onRestyled } from "../../../appearance/appearance";
import { terminalTheme } from "../../../appearance/schemes";
import { messageOf, useBridge, useEvent } from "../../../bridge/bridge";
import { copyText } from "../../../ui/clipboard";
import { Icon } from "../../../ui/Icon";
import type { Folder } from "./useFarFolders";

type State = "asking" | "open" | "ended" | { readonly failed: string };

const looks = () => ({
  theme: terminalTheme(activeScheme()),
  fontFamily: getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim(),
  fontSize: getAppearance().size,
});

/** The keys that open the terminal, and that leave it for what was in use before. */
export const isTerminalKey = (event: KeyboardEvent): boolean =>
  event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && event.code === "Backquote";

/** The terminal of a folder of another computer (analysis-folder.html#terminal). The server keeps it, and what it printed. */
export function FarTerminal({ folder }: { folder: Folder }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const host = useRef<HTMLDivElement>(null);
  const screen = useRef<Terminal>(undefined);
  const id = useRef<string>(undefined);
  const [state, setState] = useState<State>("asking");
  const [again, setAgain] = useState(0);
  const label = t`Terminal in ${folder.name}`;

  useEvent("folders.said", ({ terminal, text }) => {
    if (terminal === id.current) screen.current?.write(text);
  });
  useEvent("folders.hungup", ({ terminal }) => {
    if (terminal === id.current) setState("ended");
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` opens another in the place of the one that ended
  useEffect(() => {
    const node = host.current;
    if (node === null) return;
    let gone = false;
    const undo: (() => void)[] = [];
    setState("asking");
    id.current = undefined;
    const begin = async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      if (gone) return;
      // Its margin is of the colour of the scheme too.
      const paint = ({ theme }: ReturnType<typeof looks>) => {
        node.style.background = theme.background;
      };
      const look = looks();
      paint(look);
      const made = new Terminal({ ...look, minimumContrastRatio: 4.5, scrollback: 10_000 });
      const fit = new FitAddon();
      made.loadAddon(fit);
      made.open(node);
      fit.fit();
      screen.current = made;
      undo.push(() => made.dispose());
      const { cols, rows } = made;
      const { terminal, printed } = await bridge.request("folders.terminal", {
        id: folder.id,
        cols,
        rows,
      });
      if (gone) return;
      id.current = terminal;
      // Programs ask the terminal what it is: what was asked before was answered then, and is not answered twice.
      let live = false;
      made.write(printed, () => {
        live = true;
      });
      const tell = (method: "folders.type" | "folders.resize", params: object) =>
        bridge.request(method, { terminal, ...params } as never).catch(() => {
          if (!gone) setState("ended");
        });
      made.onData((text) => {
        if (live) tell("folders.type", { text });
      });
      made.onResize((size) => tell("folders.resize", { cols: size.cols, rows: size.rows }));
      made.attachCustomKeyEventHandler((event) => {
        if (isTerminalKey(event)) return false;
        // Ctrl+C stops what runs: to copy it is Ctrl+Shift+C, as in the terminals of Linux and Windows.
        if (event.ctrlKey && event.shiftKey && event.code === "KeyC") {
          event.preventDefault();
          if (event.type === "keydown" && made.hasSelection()) void copyText(made.getSelection());
          return false;
        }
        return true;
      });
      const sized = new ResizeObserver(() => fit.fit());
      sized.observe(node);
      undo.push(() => sized.disconnect());
      undo.push(
        onRestyled(() => {
          const next = looks();
          paint(next);
          Object.assign(made.options, next);
          fit.fit();
        }),
      );
      setState("open");
    };
    begin().catch((error: unknown) => {
      if (!gone) setState({ failed: messageOf(error) });
    });
    return () => {
      gone = true;
      screen.current = undefined;
      for (const one of undo) one();
    };
  }, [bridge, folder.id, again]);
  useEffect(() => {
    if (state !== "open") return;
    screen.current?.textarea?.setAttribute("aria-label", label);
    screen.current?.focus();
  }, [label, state]);

  const open = () => setAgain((times) => times + 1);
  return (
    <div className="tm">
      <div className="tm-screen" ref={host} inert={state !== "open" && state !== "ended"} />
      {state === "asking" && (
        <p className="notice" role="status">
          <Icon name="clock" />
          <span>
            <Trans>Connecting to {folder.computer}…</Trans>
          </span>
        </p>
      )}
      {state === "ended" && (
        <p className="notice" role="status">
          <Icon name="stop" />
          <span>
            <Trans>The terminal ended.</Trans>
          </span>
          <button className="btn btn-sm" type="button" onClick={open}>
            <Trans>Open it again</Trans>
          </button>
        </p>
      )}
      {typeof state === "object" && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          <span>{state.failed}</span>
          <button className="btn btn-sm" type="button" onClick={open}>
            <Trans>Try again</Trans>
          </button>
        </p>
      )}
    </div>
  );
}
