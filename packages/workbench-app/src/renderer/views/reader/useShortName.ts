import { useRequest } from "../../bridge/bridge";
import { shortName } from "../../pdf/anchor";
import { inboxIdOf, type ReaderTarget } from "../../pdf/target";

/**
 * What the reader calls a PDF ("Okonkwo 2019"): by its reference, or by what is known of the document that waits for a
 * library; a file of the project by its own title or name.
 */
export function useShortName(
  target: ReaderTarget | undefined,
  own: { title?: string | undefined; name?: string | undefined } = {},
): string {
  const ref = target !== undefined && "ref" in target ? target.ref : undefined;
  const path = target !== undefined && "path" in target ? target.path : undefined;
  const waiting = inboxIdOf(target);
  const source = useRequest("library.source", ref === undefined ? null : { qualifiedRef: ref });
  const inbox = useRequest("imports.list", waiting === undefined ? null : {});
  const fields = inbox.data?.documents.find(({ id }) => id === waiting)?.fields;
  const year = Number.parseInt(fields?.year ?? "", 10);
  return shortName(
    source.data?.metadata ??
      (fields && {
        authors: fields.authors ?? [],
        ...(Number.isNaN(year) ? {} : { year }),
      }),
    {
      title: own.title ?? fields?.title,
      name: own.name ?? (path ?? ref)?.split(/[\\/]/).at(-1),
    },
  );
}
