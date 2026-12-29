import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../bridge/bridge";
import { go, goAsk, goFile, goReference, type Route } from "../route";
import { useAgentConnected, useAgentModel, useHasModel } from "../ui/AgentModel";
import type { EditorCommand } from "../ui/editor-commands";
import { openHelp } from "../ui/HelpButton";
import { togglePanel } from "../ui/panels";
import { nameOf } from "../views/library/types";
import { chooseSession } from "./useForYou";

interface Hit {
  key: string;
  name: string;
  kind: string;
  keys?: string;
  /** Why it cannot be done now, in words. */
  off?: string | undefined;
  run(): void;
}

/** What was looked for and not read: each kind says its own reason. */
interface Found {
  hits: Hit[];
  references?: string;
  files?: string;
}

const LIMIT = 8;
const includes = (text: string, query: string) => text.toLowerCase().includes(query);

/** The references and the files that match, asked of the server a moment after the last key. */
function useMatches(query: string): Found {
  const { t } = useLingui();
  const bridge = useBridge();
  const [found, setFound] = useState<Found>({ hits: [] });
  useEffect(() => {
    if (query === "") return setFound({ hits: [] });
    let current = true;
    const timer = setTimeout(() => {
      void Promise.allSettled([
        bridge.request("library.sources", { filter: query, limit: LIMIT }),
        bridge.request("files.find", { query, limit: LIMIT }),
      ]).then(([references, files]) => {
        if (!current) return;
        const rows = references.status === "fulfilled" ? references.value.rows : [];
        const paths = files.status === "fulfilled" ? files.value.files : [];
        setFound({
          ...(references.status === "rejected" && { references: messageOf(references.reason) }),
          ...(files.status === "rejected" && { files: messageOf(files.reason) }),
          hits: [
            ...rows.map((row) => ({
              key: `reference ${row.qualifiedRef}`,
              name: row.title,
              kind: row.retraction === "retracted" ? t`Retracted reference` : t`Reference`,
              run: () => goReference(row.qualifiedRef),
            })),
            ...paths.map((file) => ({
              key: `file ${file.path}`,
              name: file.path,
              kind: t`File`,
              run: () => goFile(file.path),
            })),
          ],
        });
      });
    }, 150);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [bridge, query, t]);
  return found;
}

/**
 * Search and commands (docs/design/mockups/palette.js): one box for going to a place, finding something of the project and
 * doing something. Typing ">" keeps only the commands; with an editor of text behind it, also those of the editor.
 */
export function Palette({
  first,
  editor,
  onClose,
}: {
  /** What is in the box when it opens. */
  first: string;
  /** What the editor that had the keyboard can do. */
  editor: readonly EditorCommand[];
  onClose(): void;
}) {
  const { t } = useLingui();
  const id = useId();
  const [text, setText] = useState(first);
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const raw = text.trim().toLowerCase();
  const only = raw.startsWith(">");
  const query = only ? raw.slice(1).trim() : raw;
  const agent = useAgentModel();
  const hasModel = useHasModel();
  const connected = useAgentConnected();
  const sessions = useRequest("agent.sessions", connected ? {} : null);
  const libraries = useRequest("library.libraries", {});
  const found = useMatches(only ? "" : query);

  const commands = useMemo((): Hit[] => {
    const place = (name: string, kind: string, route: Route): Hit => ({
      key: `place ${route}`,
      name,
      kind,
      run: () => go(route),
    });
    return [
      place(t`Go to Agent`, t`Place`, "agent"),
      place(t`Go to Files`, t`Place`, "files"),
      place(t`Go to Library`, t`Place`, "library"),
      place(t`Go to Notes`, t`Place`, "map"),
      place(t`Go to Analysis`, t`Place`, "notebook"),
      place(t`Go to Claims`, t`Place`, "ledger"),
      place(t`Search literature…`, t`Library`, "discover"),
      place(t`Review imported documents`, t`Library`, "imports"),
      place(t`Open the vocabulary`, t`Library`, "keywords"),
      place(t`Manage environments`, t`Analysis`, "environments"),
      place(t`Run again and compare`, t`Analysis`, "kept-results"),
      place(t`Package to deposit`, t`Analysis`, "deposit"),
      place(t`Change the language…`, t`Settings`, "settings-appearance"),
      place(t`Choose the models`, t`Settings`, "settings-models"),
      {
        key: "side",
        name: t`Show or hide the side panel`,
        kind: t`View`,
        keys: "Ctrl+B",
        run: () => togglePanel("side"),
      },
      {
        key: "dock",
        name: t`Show or hide the dock`,
        kind: t`View`,
        keys: "Ctrl+J",
        run: () => togglePanel("dock"),
      },
      { key: "help", name: t`Help`, kind: t`View`, keys: "F1", run: openHelp },
    ];
  }, [t]);

  const foundGroups = useMemo((): { name: string; hits: Hit[] }[] => {
    const shownCommands = commands.filter((hit) => query === "" || includes(hit.name, query));
    if (only)
      return [
        {
          name: t`Editor`,
          hits: editor
            .filter(({ name }) => query === "" || includes(name, query))
            .map(({ id, ...command }) => ({ key: `editor ${id}`, kind: t`Editor`, ...command })),
        },
        { name: t`Commands`, hits: shownCommands },
      ];
    const project: Hit[] = [];
    if (query !== "") project.push(...found.hits);
    project.push(
      ...(sessions.data?.sessions ?? [])
        .filter((session) => query === "" || includes(session.title, query))
        .slice(0, query === "" ? 3 : LIMIT)
        .map((session) => ({
          key: `session ${session.id}`,
          name: session.title,
          kind: t`Session`,
          run: () => {
            chooseSession(session.id);
            go("agent");
          },
        })),
    );
    return [
      { name: query === "" ? t`Recent` : t`In this project`, hits: project },
      { name: t`Commands`, hits: shownCommands },
    ];
  }, [commands, editor, found.hits, only, query, sessions.data, t]);

  // What was typed is also a question, whatever was found; a command is not.
  const why = agent.state === "blocked" ? agent.why : undefined;
  const groups = [...foundGroups];
  if (hasModel && !only && query !== "")
    groups.push({
      name: t`Agent`,
      hits: [
        {
          key: "ask",
          name: t`Ask the agent: “${text.trim()}”`,
          kind: why ?? t`New session`,
          off: why,
          run: () => goAsk(text.trim()),
        },
      ],
    });
  // A place that could not be read is named with its reason: what is not listed may be there.
  const missed: string[] = [];
  if (!only && query !== "") {
    if (found.references !== undefined)
      missed.push(t`References were not searched. ${found.references}`);
    for (const library of libraries.data?.path ?? []) {
      const name = nameOf(library);
      if (library.status === "missing")
        missed.push(t`The library “${name}” was not searched. Its folder was not found.`);
      else if (library.status === "id_mismatch")
        missed.push(t`The library “${name}” was not searched. Its folder holds another library.`);
    }
    if (found.files !== undefined) missed.push(t`Files were not searched. ${found.files}`);
    const unheard = sessions.error ?? (connected ? undefined : why);
    if (unheard !== undefined)
      missed.push(t`Sessions with the agent were not searched. ${unheard}`);
  }

  const hits = groups.flatMap((group) => group.hits);
  const chosen = hits.length === 0 ? -1 : Math.min(at, hits.length - 1);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  });

  const run = (hit: Hit | undefined) => {
    if (hit === undefined || hit.off !== undefined) return;
    onClose();
    hit.run();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && hits.length > 0) setAt((chosen + step + hits.length) % hits.length);
    else if (event.key === "Enter") run(hits[chosen]);
    else if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    } else if (event.key !== "Tab") return;
    // Tab stays here: the box is a modal with one control.
    event.preventDefault();
  };

  let index = -1;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a click beside the box closes it; the keyboard has Escape
    <div
      className="scrim palette-scrim"
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label={t`Search and commands`}>
        <input
          className="palette-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-label={t`Search and commands`}
          aria-activedescendant={chosen < 0 ? undefined : `${id}-${chosen}`}
          placeholder={t`Search the project, or type > for commands`}
          autoComplete="off"
          spellCheck={false}
          // biome-ignore lint/a11y/noAutofocus: the box was opened to type in it
          autoFocus
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
        <div
          ref={list}
          className="palette-list"
          id={`${id}-list`}
          role="listbox"
          aria-label={t`Results`}
          hidden={hits.length === 0}
        >
          {groups.map(
            (group, place) =>
              group.hits.length > 0 && (
                // biome-ignore lint/a11y/useSemanticElements: a group of options inside a listbox
                <div key={group.name} role="group" aria-labelledby={`${id}-group-${place}`}>
                  <div className="palette-group" id={`${id}-group-${place}`}>
                    {group.name}
                  </div>
                  {group.hits.map((hit) => {
                    index += 1;
                    return (
                      // biome-ignore lint/a11y/useKeyWithClickEvents: the box above has the keyboard
                      // biome-ignore lint/a11y/useFocusableInteractive: aria-activedescendant points here
                      <div
                        key={hit.key}
                        className="palette-row"
                        role="option"
                        aria-selected={index === chosen}
                        aria-disabled={hit.off !== undefined || undefined}
                        title={hit.off}
                        id={`${id}-${index}`}
                        onClick={() => run(hit)}
                      >
                        <span className="palette-name">{hit.name}</span>
                        <span className="palette-kind">{hit.kind}</span>
                        {hit.keys !== undefined && <kbd>{hit.keys}</kbd>}
                      </div>
                    );
                  })}
                </div>
              ),
          )}
        </div>
        {hits.every((hit) => hit.key === "ask") && (
          <p className="palette-empty" role="status">
            <Trans>Nothing in this project matches “{text}”.</Trans>
          </p>
        )}
        {missed.length > 0 && (
          <div className="palette-missed" role="status">
            {missed.map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** Ctrl+K or ⌘K opens it, and closes it again. Ctrl+Shift+P opens it with the commands, as in VS Code (ADR-0109). */
export function usePaletteKey(toggle: (commands: boolean) => void): void {
  const latest = useRef(toggle);
  useEffect(() => {
    latest.current = toggle;
  });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== (event.shiftKey ? "p" : "k")) return;
      event.preventDefault();
      event.stopPropagation();
      latest.current(event.shiftKey);
    };
    const onAsk = () => latest.current(true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("kinquiria-commands", onAsk);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("kinquiria-commands", onAsk);
    };
  }, []);
}
