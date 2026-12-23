import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { baseName, formatBytes } from "../../ui/paths";
import { useOpenPdf } from "../../views/reader/useReader";
import { lookMenu } from "../shared/fileMenu";
import { PdfGutter } from "../shared/PdfGutter";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

/** A PDF to look at; it is read, and written on, in the reader. */
export default function PdfViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { path } = document;
  const name = baseName(path);
  const target = useRef({ path }).current;
  const opening = useOpenPdf(target);
  const [page, setPage] = useState(1);
  const pages = opening.state === "ready" ? opening.pdf.pages : undefined;
  const bytes = formatBytes(document.read.bytes);
  const size =
    pages === undefined
      ? bytes
      : `${t`${plural(pages, { one: "# page", other: "# pages" })}`}, ${bytes}`;
  useContribution(host, { size, menu: lookMenu(host) }, size);
  return (
    <PdfGutter
      opening={opening}
      name={name}
      label={pages === undefined ? name : t`${name}, page ${Math.min(page, pages)} of ${pages}`}
      widest={1.25}
      whole
      opens={t`Opening the PDF…`}
      onPage={setPage}
    />
  );
}
