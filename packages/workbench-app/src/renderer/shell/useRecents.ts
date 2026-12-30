import { useEffect, useState } from "react";
import { useBridge } from "../bridge/bridge";
import { remember, remembered } from "../ui/project-memory";
import { stillThere } from "../ui/still-there";
import { authorYear } from "../views/library/taxonomy-editor";
import { isSame, type Recent, readRecents, seen } from "./recent";

const WHAT = "recent";

/** Notes what the person has in front, as it changes. */
export function useNoteRecent(project: string | undefined, now: Recent | undefined): void {
  const { kind, id } = now ?? {};
  useEffect(() => {
    if (project === undefined || kind === undefined || id === undefined) return;
    remember(project, WHAT, seen(readRecents(remembered(project, WHAT)), { kind, id }));
  }, [project, kind, id]);
}

export interface NamedRecent extends Recent {
  readonly name: string;
}

/** The last ones that are still there, without the one in front, each with the name it is shown by. */
export function useRecents(
  project: string | undefined,
  now: Recent | undefined,
  most: number,
): readonly NamedRecent[] {
  const bridge = useBridge();
  const [list, setList] = useState<readonly NamedRecent[]>([]);
  // The box is opened over one page, which does not change while it is open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once for each opening
  useEffect(() => {
    if (project === undefined) return;
    let current = true;
    const all = readRecents(remembered(project, WHAT)).filter(
      (one) => now === undefined || !isSame(one, now),
    );
    const files = stillThere(
      bridge,
      all.flatMap(({ kind, id }) => (kind === "reference" ? [] : [id])),
    );
    const names = all.map(async (one): Promise<readonly NamedRecent[]> => {
      if (one.kind !== "reference")
        return (await files).has(one.id) ? [{ ...one, name: one.id }] : [];
      const found = await bridge
        .request("library.source", { qualifiedRef: one.id })
        .catch(() => undefined);
      const { authors = [], year, title } = found?.metadata ?? {};
      // Two works of one author and year are told apart by their titles.
      const name = [authorYear(authors[0], year), title].filter(Boolean).join(" · ");
      return name === "" ? [] : [{ ...one, name }];
    });
    void Promise.all(names).then((rows) => {
      if (current) setList(rows.flat().slice(0, most));
    });
    return () => {
      current = false;
    };
  }, [bridge, project]);
  return list;
}
