import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { size } from "../../ui/file-size";
import { useShortPath } from "../../ui/useShortPath";
import { type Libraries, type Location, nameOf, type Share } from "./types";

/** The dialogs of the page; the ones about one library are about the selected one. */
export type ManagerDialog =
  "new" | "add" | "open" | "find" | "rename" | "share" | "export" | "remove";

export interface LibraryManagerState {
  /** The libraries the project reads, in order, and the ones this person has that it does not read. */
  readonly here: readonly Location[];
  readonly out: readonly Location[];
  readonly selected: Location | undefined;
  select(id: string): void;
  readonly dialog: ManagerDialog | undefined;
  open(dialog: ManagerDialog | undefined): void;
  /** What the last change did, with the way back; or why it was not made. */
  readonly said:
    | {
        readonly text: string;
        readonly error?: boolean;
        readonly undo?: () => void;
        /** A file outside the project that was made. */
        readonly file?: string;
      }
    | undefined;
  move(id: string, to: number): void;
  setReadOnly(location: Location, readOnly: boolean): void;
  setShare(location: Location, share: Share, label: string): void;
  rename(location: Location, name: string): Promise<void>;
  remove(location: Location): Promise<void>;
  include(location: Location): void;
  forget(location: Location): void;
  create(name: string, root: string | undefined): Promise<void>;
  exportTo(location: Location, folder: string, articles: Articles): Promise<void>;
  openFile(file: string): Promise<void>;
  add(root: string, finding: Location | undefined): Promise<void>;
}

type Articles = Methods["library.file.make"]["params"]["articles"];
type Policy = NonNullable<Location["policy"]>;

/**
 * The libraries of the project (library-manager.html). Every change is kept at once and can be undone: the order and what
 * is allowed are one save of the project's path, so undoing is saving the path there was before.
 */
export function useLibraryManager(
  libraries: Libraries | undefined,
  reload: () => void,
): LibraryManagerState {
  const { t } = useLingui();
  const short = useShortPath();
  const bridge = useBridge();
  const [selectedId, setSelectedId] = useState<string>();
  const [dialog, setDialog] = useState<ManagerDialog>();
  const [said, setSaid] = useState<LibraryManagerState["said"]>();
  const here = libraries?.path ?? [];
  const inside = new Set(here.map((location) => location.id));
  const out = (libraries?.registered ?? []).filter((location) => !inside.has(location.id));

  const save = async (path: readonly Location[]) => {
    const policies = Object.fromEntries(
      path.flatMap(({ id, policy }) =>
        policy === undefined || Object.keys(policy).length === 0 ? [] : [[id, policy]],
      ),
    );
    await bridge.request("library.path.save", { resolution: path.map(({ id }) => id), policies });
  };
  /** Makes a change and says it, with its undo; a change that is refused says why and changes nothing. */
  const change = async (
    text: string,
    act: () => Promise<unknown>,
    back: () => Promise<unknown>,
  ) => {
    await act();
    reload();
    setSaid({
      text,
      undo: () => {
        void back()
          .then(
            () => setSaid(undefined),
            (failure) => setSaid({ text: messageOf(failure), error: true }),
          )
          .finally(reload);
      },
    });
  };
  const orSay = (doing: Promise<void>) =>
    void doing.catch((failure) => setSaid({ text: messageOf(failure), error: true }));
  const savePath = (text: string, next: readonly Location[]) =>
    change(
      text,
      () => save(next),
      () => save(here),
    );
  const withPolicy = (location: Location, policy: Policy) =>
    here.map((entry) =>
      entry.id === location.id ? { ...entry, policy: { ...entry.policy, ...policy } } : entry,
    );
  const registered = (location: Location) =>
    libraries?.registered.some(({ id }) => id === location.id) === true;

  return {
    here,
    out,
    selected: here.find((location) => location.id === selectedId) ?? here[0],
    select: setSelectedId,
    dialog,
    open: setDialog,
    said,
    move: (id, to) => {
      const from = here.findIndex((location) => location.id === id);
      const moved = here[from];
      if (moved === undefined || to < 0 || to >= here.length || to === from) return;
      const next = here.filter((location) => location !== moved);
      next.splice(to, 0, moved);
      const name = nameOf(moved);
      orSay(savePath(t`${name} is now number ${to + 1}.`, next));
    },
    setReadOnly: (location, readOnly) => {
      const name = nameOf(location);
      orSay(
        savePath(
          readOnly
            ? t`${name} is read-only in this project.`
            : t`${name} can be changed from this project.`,
          withPolicy(location, { read_only: readOnly }),
        ),
      );
    },
    setShare: (location, share, label) =>
      orSay(savePath(t`Shared with: ${label}.`, withPolicy(location, { share }))),
    rename: (location, name) => {
      const to = (value: string) =>
        bridge.request("library.rename", { id: location.id, name: value, confirmed: true });
      return change(
        t`Renamed to ${name}.`,
        () => to(name),
        () => to(nameOf(location)),
      );
    },
    remove: (location) => {
      const name = nameOf(location);
      return change(
        t`${name} was removed from this project.`,
        async () => {
          // A library this person never listed would be lost from sight: it is listed first, so it can be added again.
          if (!registered(location) && location.root !== undefined && location.status !== "missing")
            await bridge.request("library.register", { root: location.root });
          await save(here.filter(({ id }) => id !== location.id));
        },
        () => save(here),
      );
    },
    include: (location) => {
      const name = nameOf(location);
      setSelectedId(location.id);
      orSay(savePath(t`${name} is in this project.`, [...here, { ...location, policy: {} }]));
    },
    forget: (location) => {
      const name = nameOf(location);
      orSay(
        change(
          t`${name} is off the list. Its folder was not touched.`,
          () => bridge.request("library.unregister", { id: location.id }),
          () =>
            location.root === undefined
              ? Promise.resolve()
              : bridge.request("library.register", { root: location.root }),
        ),
      );
    },
    create: (name, root) =>
      change(
        t`${name} was created and added last.`,
        async () => {
          const made = await bridge.request("library.create", {
            name,
            ...(root === undefined ? {} : { root }),
          });
          await bridge.request("library.register", { root: made.root });
          await save([...here, { id: made.id, status: "ok" }]);
          setSelectedId(made.id);
        },
        () => save(here),
      ),
    exportTo: async (location, folder, articles) => {
      const made = await bridge.request("library.file.make", {
        libraryId: location.id,
        folder,
        articles,
      });
      const name = nameOf(location);
      const weight = size(made.bytes);
      const file = short(made.path);
      setSaid({ text: t`${name} is in ${file}, ${weight}.`, file: made.path });
    },
    openFile: async (file) => {
      const made = await bridge.request("library.file.open", { file });
      await change(
        t`${made.name} was added last.`,
        async () => {
          await bridge.request("library.register", { root: made.root });
          await save([...here, { id: made.id, status: "ok" }]);
          setSelectedId(made.id);
        },
        () => save(here),
      );
    },
    add: async (root, finding) => {
      if (finding !== undefined) {
        // The library is known at the folder that is gone: that place is forgotten before the new one is learned.
        await bridge.request("library.unregister", { id: finding.id });
        await bridge.request("library.register", { root });
        reload();
        const name = nameOf(finding);
        setSaid({ text: t`${name} was found.` });
        return;
      }
      const known = new Set((libraries?.registered ?? []).map(({ id }) => id));
      const added = await bridge.request("library.register", { root });
      const name = added.name === "" ? added.id : added.name;
      setSelectedId(added.id);
      await change(
        t`${name} was added last.`,
        async () => {
          if (!inside.has(added.id)) await save([...here, { id: added.id, status: "ok" }]);
        },
        async () => {
          await save(here);
          if (!known.has(added.id)) await bridge.request("library.unregister", { id: added.id });
        },
      );
    },
  };
}
