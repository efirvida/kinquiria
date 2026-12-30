import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useRef } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { refusedAs } from "../../bridge/refusal";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { LibraryChoice } from "./LibraryChoice";
import { documentTitle, duplicateOf, promotedRef } from "./library-import";
import { inboxReaderTarget } from "./library-remove";
import { ConfirmRemove } from "./RemoveReference";
import { type InboxRow, type Location, nameOf } from "./types";

/** What an edit, an add or a refusal said about a document. */
export interface ResultLine {
  readonly tone: "saved" | "added" | "refused";
  readonly text: string;
  /** A record a library already holds, which a refusal links to. */
  readonly ref?: string;
}

/** A result line, with a link to the reference a refusal names. */
export function ResultText({ line, onOpen }: { line: ResultLine; onOpen(ref: string): void }) {
  const icon = { refused: "x-circle", added: "check-circle", saved: "check" } as const;
  const { ref } = line;
  return (
    <p className="inbox-result" role="status">
      <Icon name={icon[line.tone]} />
      <span>
        {line.text}
        {ref !== undefined && (
          <>
            {" "}
            <a
              href={HREF.library}
              onClick={(event) => {
                event.preventDefault();
                onOpen(ref);
              }}
            >
              <Trans>Open that reference</Trans>
            </a>
          </>
        )}
      </span>
    </p>
  );
}

/** The name of a library of the project, or its id when the project does not have it. */
export const libraryNameIn = (path: readonly Location[]) => (id: string) => {
  const location = path.find((entry) => entry.id === id);
  return location === undefined ? id : nameOf(location);
};

/** The library a waiting document was taken out of; one that went back in is no longer excluded. */
export const exclusionOf = (row: InboxRow) =>
  row.state === "waiting" ? row.excludedFrom : undefined;

/** The confirmation of Discard: the document, or the several selected, leaves Documents to review for good; the person's notes stay. */
export function DiscardDialog({
  rows,
  path,
  onCancel,
  onDiscarded,
}: {
  rows: readonly InboxRow[];
  path: readonly Location[];
  onCancel(): void;
  /** They are gone; `title` is how the document was called, or how many they were. */
  onDiscarded(title: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const many = rows.length > 1;
  const [first] = rows;
  const title =
    many || first === undefined
      ? t`${plural(rows.length, { one: "# document", other: "# documents" })}`
      : documentTitle(first);
  const from = rows.map((row) => exclusionOf(row)?.libraryId).find((id) => id !== undefined);
  return (
    <ConfirmRemove
      act="discard"
      many={many}
      title={title}
      hasPdf={rows.some((row) => inboxReaderTarget(row) !== undefined)}
      {...(from === undefined ? {} : { excludedFrom: libraryNameIn(path)(from) })}
      onCancel={onCancel}
      onConfirm={async () => {
        const { results } = await bridge.request("imports.discardMany", {
          ids: rows.map(({ id }) => id),
        });
        const refused = results.find((one) => one.refused !== undefined)?.refused;
        if (refused !== undefined) throw refusedAs(refused);
        onDiscarded(title);
      }}
    />
  );
}

const ADDED_AT_ONCE = 20;

/**
 * Add to a library: a person's choice, one library, for one document or for all the ready ones. A read-only or missing
 * library is drawn disabled, with the reason. What came of each document is told apart, since one can be refused.
 */
export function AddToLibrary({
  rows,
  path,
  onDone,
  onCancel,
}: {
  rows: readonly InboxRow[];
  path: readonly Location[];
  onDone(results: Readonly<Record<string, ResultLine>>, library: string): void;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [first] = rows;
  // A document excluded from a library is added back there by default: the same reference returns.
  const back = rows.length === 1 && first !== undefined ? exclusionOf(first)?.libraryId : undefined;
  const nameIn = libraryNameIn(path);

  const adding = useRef(false);
  const stopped = useRef(false);
  const add = async (libraryId: string, said: (done: number) => void) => {
    adding.current = true;
    const name = nameIn(libraryId);
    const results: Record<string, ResultLine> = {};
    const ids = rows.map(({ id }) => id);
    const answered: Methods["imports.promoteMany"]["result"]["results"][number][] = [];
    try {
      // In groups: each PDF is read, and who waits sees how far it is and can stop.
      for (let at = 0; at < ids.length && !stopped.current; at += ADDED_AT_ONCE) {
        if (ids.length > ADDED_AT_ONCE) said(at);
        const { results: some } = await bridge.request("imports.promoteMany", {
          ids: ids.slice(at, at + ADDED_AT_ONCE),
          libraryId,
        });
        answered.push(...some);
      }
    } catch (failure) {
      // Those already added are told as such, and the others with the reason.
      const message = messageOf(failure);
      for (const id of ids.slice(answered.length))
        results[id] = { tone: "refused", text: t`Not added: ${message}` };
    } finally {
      adding.current = false;
    }
    for (const { id, refused } of answered)
      if (refused === undefined) results[id] = { tone: "added", text: t`Added to ${name}.` };
      else {
        const message = messageOf(refusedAs(refused));
        const held = duplicateOf(message);
        const holder = held === undefined ? "" : nameIn(held.libraryId);
        results[id] =
          held === undefined
            ? {
                tone: "refused",
                text:
                  refused.code === "may_be_known"
                    ? t`Not added: it may be a work you already have.`
                    : t`Not added: ${message}`,
              }
            : {
                tone: "refused",
                text: t`Not added: it is already in ${holder}.`,
                ref: promotedRef(held.libraryId, held.sourceId),
              };
      }
    onDone(results, name);
  };

  const count = rows.length;
  const title = first === undefined ? "" : documentTitle(first);
  return (
    <LibraryChoice
      path={path}
      start={back}
      onAdd={add}
      onCancel={() => {
        // What was added stays, and is told; the rest is not begun.
        if (adding.current) stopped.current = true;
        else onCancel();
      }}
      note={
        count === 1 ? (
          <Trans>
            Add <b>{title}</b>? It becomes one reference in the library you choose.
          </Trans>
        ) : (
          <Trans>
            Add <b>{count} documents</b>? Each becomes one reference in the library you choose. The
            ones to confirm stay here.
          </Trans>
        )
      }
    />
  );
}
