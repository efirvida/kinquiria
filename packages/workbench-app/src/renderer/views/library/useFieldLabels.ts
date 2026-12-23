import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useLingui } from "@lingui/react/macro";

type Field = Methods["library.source.history"]["result"]["entries"][number]["field"];

/** The fields of a reference as a person reads them. */
export function useFieldLabels(): Record<Field, string> {
  const { t } = useLingui();
  return {
    title: t`Title`,
    authors: t`Authors`,
    year: t`Year`,
    container: t`Venue`,
    volume: t`Volume`,
    pages: t`Pages`,
    publisher: t`Publisher`,
    doi: "DOI",
    isbn: "ISBN",
    issn: "ISSN",
    url: t`Link`,
    abstract: t`Abstract`,
    entryType: t`Kind`,
  };
}
