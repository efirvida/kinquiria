import { useLingui } from "@lingui/react/macro";
import { useEffect, useMemo, useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import type { IconName } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { authorYear } from "../library/taxonomy-editor";
import type { Mention } from "./types";

export interface MentionRow extends Mention {
  readonly icon: IconName;
  /** What it is, after its name. */
  readonly meta: string;
}
export interface MentionGroup {
  readonly label: string;
  readonly rows: readonly MentionRow[];
}

const LIMIT = 4;

/** What "@" and the letters after it can name in the project; undefined while nothing is being named. */
export function useMentions(query: string | undefined): readonly MentionGroup[] {
  const { t } = useLingui();
  const bridge = useBridge();
  const open = query !== undefined;
  const words = (query ?? "").toLowerCase();
  const notes = useRequest("notes.list", open ? {} : null);
  const claims = useRequest("ledger.claims", open ? {} : null);
  const [found, setFound] = useState<{ references: MentionRow[]; files: MentionRow[] }>({
    references: [],
    files: [],
  });
  useEffect(() => {
    if (!open) return;
    let current = true;
    const timer = setTimeout(
      () => {
        void Promise.allSettled([
          bridge.request("library.sources", {
            limit: LIMIT,
            ...(words === "" ? {} : { filter: words }),
          }),
          bridge.request("files.find", { query: words, limit: LIMIT }),
        ]).then(([references, files]) => {
          if (!current) return;
          setFound({
            references: (references.status === "fulfilled" ? references.value.rows : []).map(
              (row) => ({
                kind: "reference",
                name: authorYear(row.firstAuthor, row.year) || row.title,
                ref: row.qualifiedRef,
                icon: "book-open",
                meta: row.title,
              }),
            ),
            files: (files.status === "fulfilled" ? files.value.files : []).map((file) => ({
              kind: "file",
              name: baseName(file.path),
              ref: file.path,
              icon: "file",
              meta: file.path.split("/").slice(0, -1).join("/"),
            })),
          });
        });
      },
      words === "" ? 0 : 150,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [bridge, open, words]);
  return useMemo(() => {
    if (!open) return [];
    const has = (text: string) => text.toLowerCase().includes(words);
    const groups: Record<Mention["kind"], MentionGroup> = {
      reference: { label: t`References`, rows: found.references },
      note: {
        label: t`Notes`,
        rows: (notes.data?.notes ?? [])
          .filter((note) => has(note.name))
          .slice(0, LIMIT)
          .map((note) => ({
            kind: "note",
            name: note.name,
            ref: note.path,
            icon: "pencil",
            meta: t`Note`,
          })),
      },
      claim: {
        label: t`Claims`,
        rows: (claims.data?.claims ?? [])
          .filter((claim) => has(claim.id) || has(claim.text))
          .slice(0, LIMIT)
          .map((claim) => ({
            kind: "claim",
            name: claim.id,
            ref: claim.id,
            icon: "target",
            meta: claim.text,
          })),
      },
      file: { label: t`Files`, rows: found.files },
    };
    return Object.values(groups).filter((group) => group.rows.length > 0);
  }, [open, words, found, notes.data, claims.data, t]);
}
