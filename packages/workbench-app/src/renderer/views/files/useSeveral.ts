import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type DragEvent, useRef, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { baseName } from "../../ui/paths";
import { EMPTY_SELECTION, type Modifiers, pick, type Selection } from "../../ui/selection";
import type { TreeSeveral } from "./FileTree";
import { folderOf, type Move, movesInto, outermost } from "./moving";
import type { Entry } from "./types";
import type { Row } from "./useFileTree";

const DRAGGED = "application/x-kinquiria-files";
/** What the system calls the files that come from another program: its file manager. */
const OUTSIDE = "Files";
const NONE: ReadonlySet<string> = new Set();
/** How long something is held over a closed folder before it opens, as in VS Code. */
const OPENS_AFTER = 600;

/**
 * Several files of the tree at once: selecting them, copying, cutting and pasting them, and dragging them to a folder, as in
 * VS Code (ADR-0109). What is moved can be put back with Ctrl+Z, so it is not asked first.
 */
export function useSeveral({
  rows,
  moveOne,
  expand,
  onMade,
  say,
  onFailure,
}: {
  rows: readonly Row[];
  /** Gives a file or a folder another path, and all that is open with it. */
  moveOne(move: Move): Promise<void>;
  expand(dir: string): void;
  /** These are there now: they are shown, and the last one has the keyboard. */
  onMade(paths: readonly string[]): void;
  say(text: string): void;
  onFailure(text: string | undefined): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const [taken, setTaken] = useState<{
    readonly paths: readonly string[];
    readonly cut: boolean;
  }>();
  const [over, setOver] = useState<string>();
  const undo = useRef<readonly Move[]>([]);
  /** Empty when it is another window of the application that drags: its files are of another project. */
  const dragged = useRef<readonly string[]>([]);
  const opening = useRef<{ readonly dir: string; readonly timer: ReturnType<typeof setTimeout> }>(
    undefined,
  );

  const order = rows.map((row) => row.entry.path);
  const there = selection.selected.filter((path) => order.includes(path));
  const picked = there.length > 1 ? new Set(there) : NONE;
  /** What is asked of a row that is one of the selected is asked of all. */
  const withIt = (path: string): readonly string[] => (picked.has(path) ? there : [path]);
  const placeOf = (dir: string) => (dir === "" ? t`the project` : `${dir}/`);
  const nameOf = (paths: readonly string[]) =>
    paths.length === 1
      ? baseName(paths[0] ?? "")
      : t`${plural(paths.length, { one: "# item", other: "# items" })}`;

  /** Moves them one after the other, and stops at the first that is refused: the ones before stay where they went. */
  const moveAll = async (moves: readonly Move[]): Promise<readonly Move[]> => {
    const done: Move[] = [];
    onFailure(undefined);
    try {
      for (const move of moves) {
        await moveOne(move);
        done.push(move);
      }
    } catch (failure) {
      const name = baseName(moves[done.length]?.from ?? "");
      onFailure(t`${name} was not moved: ${messageOf(failure)}`);
    }
    if (done.length > 0) {
      // What was cut or copied may have another path now.
      setTaken(undefined);
      onMade(done.map(({ to }) => to));
    }
    return done;
  };
  const moveTo = async (paths: readonly string[], dir: string) => {
    const done = await moveAll(movesInto(paths, dir));
    if (done.length === 0) return;
    undo.current = done;
    const moved = nameOf(done.map(({ to }) => to));
    say(t`${moved} moved to ${placeOf(dir)}. Ctrl+Z undoes it.`);
  };
  const copyTo = async (paths: readonly string[], dir: string) => {
    const made: string[] = [];
    onFailure(undefined);
    const all = outermost(paths);
    try {
      for (const path of all)
        made.push((await bridge.request("files.copy", { path, to: dir })).path);
    } catch (failure) {
      const name = baseName(all[made.length] ?? "");
      onFailure(t`${name} was not copied: ${messageOf(failure)}`);
    }
    if (made.length === 0) return;
    onMade(made);
    const copied = nameOf(made);
    say(t`${copied} copied to ${placeOf(dir)}.`);
  };
  /** Files and folders of the computer, dropped from another program: they stay where they are, and the project has a copy. */
  const bring = async (files: readonly File[], dir: string) => {
    onFailure(undefined);
    if (!isDesktop())
      return onFailure(t`Only the desktop application can copy files into the project.`);
    const place = placeOf(dir);
    say(t`Copying to ${place}…`);
    try {
      const answer = await desktop(bridge).request("files.add", { files, to: dir });
      const { added = [], refused = [] } = answer ?? {};
      const names = refused.map((name) => name || t`something that is not a file`).join(", ");
      if (refused.length > 0) onFailure(t`Not copied: ${names}. What cannot be read stays out.`);
      if (added.length === 0) return say("");
      onMade(added);
      const copied = nameOf(added);
      say(t`${copied} copied to ${place}.`);
    } catch (failure) {
      say("");
      onFailure(messageOf(failure));
    }
  };
  const paste = (dir: string) => {
    if (taken === undefined) return;
    if (!taken.cut) return void copyTo(taken.paths, dir);
    void moveTo(taken.paths, dir);
  };
  const copy = (path: string, cut: boolean) => setTaken({ paths: withIt(path), cut });
  /** A rename is put back with Ctrl+Z too. */
  const renamed = (move: Move) => {
    undo.current = [move];
  };

  const several: TreeSeveral = {
    picked,
    cut: taken?.cut === true ? new Set(taken.paths) : NONE,
    over,
    onPick: (path, from, modifiers: Modifiers) =>
      setSelection((now) => {
        const known = now.selected.some((one) => order.includes(one));
        const start = known ? now : { selected: [from], primary: from, anchor: from };
        // The first row taken with Ctrl is that row alone when the keyboard was on it already.
        return !known && from === path && modifiers.range !== true
          ? start
          : pick(start, order, path, modifiers);
      }),
    onAll: () =>
      setSelection({
        selected: order,
        ...(order[0] === undefined ? {} : { primary: order[0], anchor: order[0] }),
      }),
    onOnly: (path) => {
      if (path === undefined) setTaken(undefined);
      setSelection(
        path === undefined ? EMPTY_SELECTION : { selected: [path], primary: path, anchor: path },
      );
    },
    onCopy: (entry, cut) => copy(entry.path, cut),
    onPaste: (entry) => paste(folderOf(entry)),
    onUndo: () => {
      const back = undo.current.toReversed().map(({ from, to }) => ({ from: to, to: from }));
      undo.current = [];
      if (back.length === 0) return;
      void moveAll(back).then((done) => {
        if (done.length > 0) say(t`Undone`);
      });
    },
  };

  const entryAt = (event: DragEvent): Entry | undefined => {
    const path = (event.target as Element)
      .closest?.('[role="treeitem"]')
      ?.getAttribute("data-path");
    return rows.find((row) => row.entry.path === path)?.entry;
  };
  const stopOpening = () => {
    clearTimeout(opening.current?.timer);
    opening.current = undefined;
  };
  const endDrag = () => {
    stopOpening();
    setOver(undefined);
  };
  const isCopy = (event: DragEvent) => event.ctrlKey || event.altKey;
  /** What the panel that holds the tree listens to. Under the last row is the folder of the project. */
  const drag = {
    onDragStart: (event: DragEvent) => {
      const entry = entryAt(event);
      if (entry === undefined) return;
      dragged.current = withIt(entry.path);
      event.dataTransfer.effectAllowed = "copyMove";
      event.dataTransfer.setData(DRAGGED, JSON.stringify(dragged.current));
      event.dataTransfer.setData("text/plain", dragged.current.join("\n"));
    },
    onDragOver: (event: DragEvent) => {
      const outside = event.dataTransfer.types.includes(OUTSIDE);
      if (!outside && !event.dataTransfer.types.includes(DRAGGED)) return;
      const entry = entryAt(event);
      const dir = folderOf(entry);
      if (!outside && dragged.current.length === 0) return;
      const copying = outside || isCopy(event);
      if (!copying && movesInto(dragged.current, dir).length === 0) return endDrag();
      event.preventDefault();
      event.dataTransfer.dropEffect = copying ? "copy" : "move";
      setOver(dir);
      if (opening.current?.dir === dir) return;
      stopOpening();
      if (entry?.kind === "dir")
        opening.current = { dir, timer: setTimeout(() => expand(dir), OPENS_AFTER) };
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) endDrag();
    },
    onDragEnd: () => {
      dragged.current = [];
      endDrag();
    },
    onDrop: (event: DragEvent) => {
      const outside = event.dataTransfer.types.includes(OUTSIDE);
      if (!outside && !event.dataTransfer.types.includes(DRAGGED)) return;
      event.preventDefault();
      endDrag();
      const dir = folderOf(entryAt(event));
      if (outside) return void bring([...event.dataTransfer.files], dir);
      const paths = dragged.current;
      dragged.current = [];
      if (paths.length > 0) void (isCopy(event) ? copyTo : moveTo)(paths, dir);
    },
  };

  return { several, drag, withIt, copy, paste: taken === undefined ? undefined : paste, renamed };
}
