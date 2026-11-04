/** A size as the mockup writes it: `3.4 GB`, `62 MB`; under a megabyte, kilobytes. */
export function size(bytes: number | undefined): string {
  if (bytes === undefined) return "—";
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  if (bytes >= 1e3) return `${Math.round(bytes / 1e3)} KB`;
  return `${bytes} B`;
}
