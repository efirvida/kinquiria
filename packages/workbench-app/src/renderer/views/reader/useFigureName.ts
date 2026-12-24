import { useLingui } from "@lingui/react/macro";
import { useCallback } from "react";
import { equationNumber, numberOf, objectUnder } from "./figures";
import type { DetectedObject } from "./types";

/** What a figure, a table or an equation is called: by its caption ("Figure 5"), or by what it is when it has none. */
export function useObjectName(): (item: DetectedObject) => string {
  const { t } = useLingui();
  return useCallback(
    (item) => {
      const number = numberOf(item.caption);
      if (item.kind === "formula") {
        const printed = equationNumber(item.caption);
        return printed === undefined ? t`Equation` : t`Equation ${printed}`;
      }
      if (item.kind === "table") return number === undefined ? t`Table` : t`Table ${number}`;
      return number === undefined ? t`Figure` : t`Figure ${number}`;
    },
    [t],
  );
}

/** The name of a box: of what was found there, or a marked area where nothing was. */
export function useFigureName(): (
  rect: readonly number[] | undefined,
  objects: readonly DetectedObject[],
) => string {
  const { t } = useLingui();
  const nameOf = useObjectName();
  return useCallback(
    (rect, objects) => {
      const item = objectUnder(rect, objects);
      return item === undefined ? t`Marked area` : nameOf(item);
    },
    [t, nameOf],
  );
}
