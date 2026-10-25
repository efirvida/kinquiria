import type { BibliometricNetwork } from "./networks.js";

/** VOSviewer JSON: numeric item ids, source_id/target_id/strength links and named weights. */
export function exportVOSviewerJSON(view: BibliometricNetwork): string {
  const ids = new Map(view.items.map((item, i) => [item.id, i + 1]));
  return JSON.stringify(
    {
      network: {
        items: view.items.map((item) => ({
          id: ids.get(item.id),
          label: item.label,
          weights: { Occurrences: item.weight },
          ...(item.cluster === undefined ? {} : { cluster: item.cluster }),
          ...(item.x === undefined ? {} : { x: item.x }),
          ...(item.y === undefined ? {} : { y: item.y }),
        })),
        links: view.links.map((link) => ({
          source_id: ids.get(link.source),
          target_id: ids.get(link.target),
          strength: link.weight,
        })),
      },
      config: { description: view.description },
    },
    null,
    2,
  );
}

/** Map has a header; network has three headerless columns: first id, second id, strength.
 * The companion description must travel with the two text files (metadata, not a map row).
 */
export function exportVOSviewerText(view: BibliometricNetwork): {
  map: string;
  network: string;
  description: string;
} {
  const ids = new Map(view.items.map((item, i) => [item.id, i + 1]));
  const optional = (["cluster", "x", "y"] as const).filter((key) =>
    view.items.some((item) => item[key] !== undefined),
  );
  const quote = (text: string) => `"${text.replace(/[\t\r\n]/g, " ").replace(/"/g, '""')}"`;
  const header = ["id", "label", "weight<Occurrences>", ...optional].join("\t");
  const rows = view.items.map((item) =>
    [
      ids.get(item.id),
      quote(item.label),
      item.weight,
      ...optional.map((key) => item[key] ?? ""),
    ].join("\t"),
  );
  return {
    map: `${[header, ...rows].join("\n")}\n`,
    network: view.links
      .map((link) => `${ids.get(link.source)}\t${ids.get(link.target)}\t${link.weight}\n`)
      .join(""),
    description: view.description,
  };
}
