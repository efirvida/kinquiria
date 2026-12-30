import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, refusalOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { saveFile } from "../../bridge/native";
import { HREF } from "../../route";
import { copyText } from "../../ui/clipboard";
import type { MenuRow } from "../../ui/Menu";
import { refusalText } from "./library-remove";
import { ActNotice, ConfirmRemove } from "./RemoveReference";
import { isReadOnly, isWritable, type Location, nameOf, type SourceRow } from "./types";

type Format = Methods["library.export"]["params"]["format"];
const EXTENSION = { bibtex: "bib", ris: "ris", csl: "json" } as const;

export interface ManyActions {
  /** What can be done with the references selected: the rows of their menu, and the buttons of their panel. */
  rows(): readonly MenuRow[];
  /** The formats a list is kept in as a file; `refs` is read when one is chosen. */
  exportRows(refs: () => Promise<readonly string[]>): readonly MenuRow[];
  copyCitations(): void;
  remove(): void;
  /** What the last action did. */
  notice: ReactNode;
  clear(): void;
  dialog: ReactNode;
}

/** Everything a person can do with several references at once (library.js `manyRows`). */
export function useManyReferences(
  many: readonly SourceRow[],
  merge: (one: string, other: SourceRow) => void,
  libraries: { readonly path: readonly Location[]; readonly registered: readonly Location[] },
  onGone: () => void,
): ManyActions {
  const { t } = useLingui();
  const bridge = useBridge();
  const [notice, setNotice] = useState<ReactNode>();
  const [deleting, setDeleting] = useState(false);
  const [one, other] = many;
  const refs = many.map(({ qualifiedRef }) => qualifiedRef);
  const from = [...new Set(many.map(({ libraryId }) => libraryId))];
  const known = [
    ...libraries.path,
    ...libraries.registered.filter(({ id }) => !libraries.path.some((one) => one.id === id)),
  ];
  const locked = known.filter((one) => from.includes(one.id) && isReadOnly(one));
  const [first] = from;
  // Each library has its own themes.
  const themes = useRequest(
    "taxonomy.get",
    from.length === 1 && first !== undefined && locked.length === 0 && many.length > 1
      ? { libraryId: first }
      : null,
  );
  useEvent("taxonomy.changed", themes.reload);

  const count = (n: number) => t`${plural(n, { one: "# reference", other: "# references" })}`;
  const attempt = (run: () => Promise<ReactNode>) =>
    void run().then(
      (said) => {
        if (said !== undefined) setNotice(said);
      },
      (failure) => setNotice(<ActNotice tone="error">{messageOf(failure)}</ActNotice>),
    );
  const textOf = async (format: Format) => {
    const { file } = await bridge.request("library.export", { refs, format });
    return new TextDecoder().decode(Uint8Array.from(atob(file), (char) => char.charCodeAt(0)));
  };
  const copy = (format: Format) =>
    attempt(async () =>
      (await copyText(await textOf(format))) ? (
        <ActNotice>{t`Copied.`}</ActNotice>
      ) : (
        <ActNotice tone="error">{t`It could not be copied.`}</ActNotice>
      ),
    );
  const exportRows: ManyActions["exportRows"] = (list) =>
    (
      [
        ["bibtex", "BibTeX (.bib)"],
        ["ris", "RIS (.ris)"],
        ["csl", "CSL-JSON (.json)"],
      ] as const
    ).map(([format, label]) => ({
      label,
      run: () =>
        attempt(async () => {
          const made = await bridge.request("library.export", {
            refs: [...(await list())],
            format,
          });
          const name = await saveFile(bridge, `references.${EXTENSION[format]}`, made.file);
          if (name === null) return undefined;
          return <ActNotice>{t`${count(made.count)} saved in ${name}.`}</ActNotice>;
        }),
    }));

  const toRead = () =>
    attempt(async () => {
      for (const qualifiedRef of refs)
        await bridge.request("reading.set", { qualifiedRef, state: "to_read" });
      return <ActNotice>{t`${count(refs.length)} marked as to read.`}</ActNotice>;
    });
  const addTo = (theme: { readonly id: string; readonly label: string }) =>
    attempt(async () => {
      for (const ref of refs)
        await bridge.request("taxonomy.assign.add", {
          ref,
          themeId: theme.id,
          ...(first === undefined ? {} : { libraryId: first }),
        });
      return <ActNotice>{t`${count(refs.length)} added to ${theme.label}.`}</ActNotice>;
    });
  const copyTo = (library: Location) =>
    attempt(async () => {
      const done = { copied: 0, reused: 0, pending: 0 };
      for (const { qualifiedRef, libraryId } of many)
        if (libraryId === library.id) done.reused += 1;
        else {
          const { action } = await bridge.request("library.copy", {
            qualifiedRef,
            targetLibraryId: library.id,
          });
          done[action] += 1;
        }
      const name = nameOf(library);
      return (
        <ActNotice tone={done.pending > 0 ? "warn" : "done"}>
          {[
            t`${count(done.copied)} copied to ${name}.`,
            ...(done.reused === 0 ? [] : [t`${count(done.reused)} it already had.`]),
            ...(done.pending === 0
              ? []
              : [t`${count(done.pending)} it may already have: your decision waits in Imports.`]),
          ].join(" ")}
        </ActNotice>
      );
    });
  const names = locked.map(nameOf).join(", ");
  const kept = locked.length === 0 ? undefined : t`${names} is read-only.`;
  const remove = () => {
    if (kept === undefined) setDeleting(true);
    else setNotice(<ActNotice tone="warn">{kept}</ActNotice>);
  };

  const targets = known.filter(
    (one) => isWritable(one) && !(from.length === 1 && first === one.id),
  );
  const real = themes.data?.themes.filter(({ reserved }) => !reserved) ?? [];
  const rows = (): readonly MenuRow[] => [
    {
      label: t`Copy citations`,
      icon: "quote",
      sub: [
        { label: t`As text (APA)`, hint: t`Ctrl C`, run: () => copy("text") },
        { label: t`As BibTeX`, run: () => copy("bibtex") },
        { label: t`Keys for the manuscript`, run: () => copy("keys") },
      ],
    },
    { label: t`Export`, icon: "download", sub: exportRows(async () => refs) },
    { label: t`Mark as to read`, icon: "bookmark", run: toRead },
    {
      label: t`Add to a theme`,
      icon: "list-tree",
      reason:
        kept ??
        (from.length > 1
          ? t`They are in different libraries, and each library has its own themes.`
          : undefined),
      sub:
        real.length === 0
          ? [{ label: t`New theme…`, icon: "plus", href: HREF.taxonomy }]
          : real.map((theme) => ({ label: theme.label, run: () => addTo(theme) })),
    },
    ...(targets.length === 0
      ? []
      : [
          {
            label: t`Copy to another library`,
            icon: "library" as const,
            sub: targets.map((one) => ({ label: nameOf(one), run: () => copyTo(one) })),
          },
        ]),
    {
      label: t`Merge these two…`,
      icon: "merge",
      reason:
        kept ??
        (many.length !== 2 || from.length > 1
          ? t`Select two references of the same library.`
          : undefined),
      run: () => one !== undefined && other !== undefined && merge(one.qualifiedRef, other),
    },
    "-",
    { label: t`Delete…`, icon: "trash", hint: t`Del`, reason: kept, run: remove },
  ];

  return {
    rows,
    exportRows,
    copyCitations: () => copy("text"),
    remove,
    notice,
    clear: () => setNotice(undefined),
    dialog: deleting && (
      <ConfirmRemove
        act="delete"
        many
        title={count(refs.length)}
        libraryName={known
          .filter(({ id }) => from.includes(id))
          .map(nameOf)
          .join(", ")}
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          const refused: string[] = [];
          for (const { qualifiedRef, title } of many)
            try {
              await bridge.request("library.source.delete", { qualifiedRef, confirm: true });
            } catch (failure) {
              const why = refusalText("delete", refusalOf(failure).code, messageOf(failure));
              refused.push(`${title}: ${why}`);
            }
          setDeleting(false);
          setNotice(
            <ActNotice tone={refused.length === 0 ? "done" : "warn"}>
              {t`${count(refs.length - refused.length)} deleted. Your notes and annotations stay in the project.`}
              {refused.map((why) => (
                <span key={why} className="ref-many-refused">
                  {why}
                </span>
              ))}
            </ActNotice>,
          );
          onGone();
        }}
      />
    ),
  };
}
