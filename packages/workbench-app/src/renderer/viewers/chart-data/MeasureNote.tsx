import type { ChartFile } from "@kinquiria/formats";
import { buildAnchor } from "@kinquiria/library/annotations";
import { useLingui } from "@lingui/react/macro";
import { createPortal } from "react-dom";
import { NoteDialog } from "../../views/analysis/NoteDialog";
import type { HostApi } from "../types";

/** A note with what was measured. It is on the figure of its page when the chart is of a PDF, and else a note by itself. */
export function MeasureNote({
  chart,
  facts,
  host,
  onCancel,
  onMade,
}: {
  chart: ChartFile;
  facts: readonly (readonly [string, string])[];
  host: Pick<HostApi, "request">;
  onCancel(): void;
  onMade(title: string): void;
}) {
  const { t } = useLingui();
  const { name, work, ref, path, page, box, sha256 } = chart.source;
  const from = [name, work].filter(Boolean).join(", ");
  const where = ref ? { qualifiedRef: ref } : path ? { path } : undefined;
  const words = [
    ...facts.map(([one, value]) => `${one}: ${value}`),
    "",
    t`Measured on the picture. These are not the authors’ numbers.`,
  ].join("\n");
  return createPortal(
    <NoteDialog
      suggested={t`Measured on ${from}`}
      text={words}
      about={t`About ${from}.`}
      create={({ title, text, tags }) =>
        host.request(
          "references.create",
          where && page && box && sha256
            ? {
                from: "pdf",
                ...where,
                kind: "note",
                title,
                text,
                ...(tags.length > 0 && { tags }),
                anchor: buildAnchor({ asset: sha256, page, rects: [box] }) as never,
              }
            : { from: "notebook", title, text, tags },
        )
      }
      onCancel={onCancel}
      onMade={({ title }) => onMade(title)}
    />,
    document.body,
  );
}
