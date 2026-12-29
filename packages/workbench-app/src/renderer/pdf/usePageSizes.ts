import { useCallback, useState } from "react";
import { FALLBACK_SIZE, type Size } from "./ReaderPages";

/** The size of each page at scale 1, as the pages report it. A page that was not drawn yet is taken as the first one. */
export function usePageSizes() {
  const [sizes, setSizes] = useState<ReadonlyMap<number, Size>>(new Map());
  const onSize = useCallback((number: number, size: Size) => {
    setSizes((known) => {
      const had = known.get(number);
      if (
        had !== undefined &&
        Math.abs(had.width - size.width) < 0.5 &&
        Math.abs(had.height - size.height) < 0.5
      )
        return known;
      return new Map(known).set(number, size);
    });
  }, []);
  const first = sizes.get(1) ?? FALLBACK_SIZE;
  const sizeOf = useCallback((number: number): Size => sizes.get(number) ?? first, [sizes, first]);
  /** For another document. */
  const forget = useCallback(() => setSizes(new Map()), []);
  return { sizeOf, onSize, forget };
}
