import { t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { messageOf, useBridge, useRequest } from "../bridge/bridge";
import { readerHref } from "../pdf/target";
import {
  go,
  goAsk,
  goClaim,
  goFile,
  goNotebook,
  goReference,
  noteHref,
  resultsHref,
} from "../route";
import { useAgentConnected, useAgentModel, useHasModel } from "../ui/AgentModel";
import type { EditorCommand } from "../ui/editor-commands";
import { menuCommands, runThere } from "../ui/menu-commands";
import { keysSaid } from "../ui/own-keys";
import { plainWords } from "../ui/plain-words.ts";
import { nameOf } from "../views/library/types";
import { commandsOfTheApplication } from "./palette-commands";
import type { Recent } from "./recent";
import { chooseSession } from "./useForYou";
import { useRecents } from "./useRecents";

interface Hit {
  key: string;
  name: string;
  kind: string;
  also?: string;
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
/** Of the commands, the ones that are shown before anything is typed: the places. */
const FIRST = 14;
const includes = (text: string, query: string) => text.toLowerCase().includes(query);
const wordsOf = (text: string) =>
  plainWords(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");
interface Named {
  readonly name: string;
  readonly kind?: string;
  readonly also?: string;
}
/**
 * Those of which every word that was typed begins a word of the name, of what it is of, or of the other words for it. The ones
 * that have the words whole in their name go first, and then those that have them there begun.
 */
function matching<T>(all: readonly T[], query: string, of: (one: T) => Named): T[] {
  const typed = wordsOf(query);
  const rank = (one: T): number => {
    const { name, kind = "", also = "" } = of(one);
    const named = wordsOf(name);
    if (typed.every((word) => named.includes(word))) return 0;
    const begun = (words: string[]) =>
      typed.every((word) => words.some((other) => other.startsWith(word)));
    if (begun(named)) return 1;
    return begun([...named, ...wordsOf(`${kind} ${also}`)]) ? 2 : 3;
  };
  return all
    .map((one) => ({ one, rank: rank(one) }))
    .filter((row) => row.rank < 3)
    .sort((a, b) => a.rank - b.rank)
    .map(({ one }) => one);
}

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
  project,
  inFront,
  onClose,
}: {
  /** What is in the box when it opens. */
  first: string;
  /** What the editor that had the keyboard can do. */
  editor: readonly EditorCommand[];
  /** What this computer remembers of the project goes by this. */
  project: string | undefined;
  /** What the page behind the box shows, which is not offered. */
  inFront: Recent | undefined;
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
  const sessions = useRequest("agent.sessions", {});
  const libraries = useRequest("library.libraries", {});
  const problems = useRequest("problems.list", {});
  const searches = useRequest("discover.saved.list", {});
  const wanted = only || query === "" ? null : {};
  const claims = useRequest("ledger.claims", wanted);
  const notes = useRequest("notes.list", wanted);
  const found = useMatches(only ? "" : query);
  const recents = useRecents(project, inFront, 5);

  const why = agent.state === "blocked" ? agent.why : undefined;
  // The menus of the place that was on screen when the box opened, which stays behind it.
  const [here] = useState(() => menuCommands(agent));
  const all = useMemo(commandsOfTheApplication, []);
  const commands = useMemo((): Hit[] => {
    const shown = new Set(here.map(({ name }) => name));
    return all
      .filter((one) => !shown.has(one.name) && (hasModel || !one.agent))
      .map(({ off = undefined, ...one }) => {
        const reason = off ?? (one.agent ? why : undefined);
        return { ...one, off: reason, ...(reason === undefined ? {} : { kind: reason }) };
      });
  }, [all, here, hasModel, why]);
  const foundGroups = useMemo((): { name: string; hits: Hit[] }[] => {
    const shownCommands = matching(commands, query, (hit) => hit);
    const ofPlace = {
      name: t`In this place`,
      hits: matching(here, query, ({ name, where }) => ({
        name,
        kind: where,
        also: all.find((one) => one.name === name)?.also ?? "",
      }))
        .sort((a, b) => Number(a.checked !== undefined) - Number(b.checked !== undefined))
        .map(({ where, reason, ...one }) => ({
          ...one,
          key: `here ${one.name}`,
          kind: reason ?? where,
          off: reason,
        })),
    };
    const ofAll = { name: t`Commands`, hits: shownCommands };
    // What only shows or hides something goes after what does something.
    const both = ofPlace.hits.some(({ checked }) => checked === undefined)
      ? [ofPlace, ofAll]
      : [ofAll, ofPlace];
    if (only)
      return [
        {
          name: t`Editor`,
          hits: matching(editor, query, (one) => one).map(({ id, ...command }) => ({
            key: `editor ${id}`,
            kind: t`Editor`,
            ...command,
          })),
        },
        ...both,
      ];
    const inProject: Hit[] = [];
    if (query !== "")
      inProject.push(
        ...found.hits,
        ...matching(claims.data?.claims ?? [], query, ({ text, id }) => ({
          name: text,
          also: id,
        }))
          .slice(0, LIMIT)
          .map(({ id, text }) => ({
            key: `claim ${id}`,
            name: `${id} ${text}`,
            kind: t`Claim`,
            run: () => goClaim(id),
          })),
        ...matching(notes.data?.notes ?? [], query, ({ title, tags }) => ({
          name: title,
          also: tags.join(" "),
        }))
          .slice(0, LIMIT)
          .map(({ path, title }) => ({
            key: `note ${path}`,
            name: title,
            kind: t`Note`,
            run: () => {
              window.location.hash = noteHref(path);
            },
          })),
        ...matching(problems.data?.problems ?? [], query, ({ text, id }) => ({
          name: text,
          also: id,
        }))
          .slice(0, LIMIT)
          .map(({ id, text }) => ({
            key: `problem ${id}`,
            name: text,
            kind: t`Open problem`,
            run: () => goClaim(id),
          })),
        ...matching(searches.data?.saved ?? [], query, (one) => one)
          .slice(0, LIMIT)
          .map(({ id, name }) => ({
            key: `search ${id}`,
            name,
            kind: t`Saved search`,
            run: () => {
              window.location.hash = resultsHref({ kind: "saved", id });
            },
          })),
      );
    else
      inProject.push(
        ...recents.map(({ kind, id, name }) => ({
          key: `recent ${kind} ${id}`,
          name,
          kind: {
            file: t`File`,
            reference: t`Reference`,
            analysis: id.endsWith(".ipynb") ? t`Notebook` : t`Script`,
          }[kind],
          run: () => {
            if (kind === "file") goFile(id);
            else if (kind === "analysis") goNotebook(id);
            else window.location.hash = readerHref({ ref: id });
          },
        })),
      );
    inProject.push(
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
      { name: query === "" ? t`Recent` : t`In this project`, hits: inProject },
      ...(query === "" ? [{ ...ofAll, hits: shownCommands.slice(0, FIRST) }] : both),
    ];
  }, [
    all,
    claims.data,
    commands,
    editor,
    here,
    found.hits,
    notes.data,
    only,
    problems.data,
    query,
    recents,
    searches.data,
    sessions.data,
    t,
  ]);

  // What was typed is also a question, whatever was found; a command is not.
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
    if (claims.error !== undefined) missed.push(t`Claims were not searched. ${claims.error}`);
    if (notes.error !== undefined) missed.push(t`Notes were not searched. ${notes.error}`);
    if (problems.error !== undefined)
      missed.push(t`Open problems were not searched. ${problems.error}`);
    if (searches.error !== undefined)
      missed.push(t`Saved searches were not searched. ${searches.error}`);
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
                        {hit.keys !== undefined && <kbd>{keysSaid(hit.keys)}</kbd>}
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

/**
 * Ctrl+K or ⌘K opens it, and closes it again. As in VS Code (ADR-0109), Ctrl+P opens it too, Ctrl+Shift+P opens it with the
 * commands, Ctrl+Shift+F searches in the files from any place, and Ctrl+, goes to Settings. A text where Ctrl+K is something else
 * (a link in Markdown, the rest of the line with the keys of Emacs) says so with `data-own-ctrl-k`, and keeps it.
 */
export function usePaletteKey(toggle: (commands: boolean) => void): void {
  const latest = useRef(toggle);
  useEffect(() => {
    latest.current = toggle;
  });
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (event.shiftKey && key === "f") {
        event.preventDefault();
        event.stopPropagation();
        runThere("files", t`Search in files…`);
        return;
      }
      if (key === "," && !event.shiftKey) {
        event.preventDefault();
        go("settings");
        return;
      }
      if (key !== "p" && (event.shiftKey || key !== "k")) return;
      if (
        key === "k" &&
        event.target instanceof Element &&
        event.target.closest("[data-own-ctrl-k]")
      )
        return;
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
