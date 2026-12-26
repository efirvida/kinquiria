import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { SetupItem } from "../../setup/SetupItem";
import { setupState } from "../../setup/setup-items";
import { useSetup } from "../../setup/useSetup";
import type { Item } from "./types";

const KEY = "kinquiria.meaning-offer";
const refusedBefore = (): boolean => {
  try {
    return localStorage.getItem(KEY) === "later";
  } catch {
    return false;
  }
};

/** Whether a step looked for passages in the libraries, where the search model makes a difference. */
export const lookedInLibraries = (item: Item): boolean =>
  item.kind === "tool" &&
  item.state === "done" &&
  (item.looked === undefined
    ? /^library_(retrieve|search_across)$/.test(item.tool)
    : item.looked.notes !== true);

/**
 * Under an answer that was looked for by its words only (agent.html `#meaning`): what search by meaning adds, and its
 * download. "Not now" is for good: Settings keeps it.
 */
export function MeaningOffer() {
  const { t } = useLingui();
  const setup = useSetup();
  const [closed, setClosed] = useState(refusedBefore);
  const [offered, setOffered] = useState(false);
  const on = setup.found.data;
  if (closed || on === undefined) return null;
  const state = setupState("meaning", on, setup.task("meaning"));
  const here = state === "ready" || state === "own";
  if (!here && !offered) setOffered(true);
  if (here && !offered) return null;
  const later = () => {
    try {
      localStorage.setItem(KEY, "later");
    } catch {
      // Without a place to remember it, it is asked again next time.
    }
    setClosed(true);
  };
  return (
    <ul className="rows card ag-offer" aria-label={t`Search by meaning`}>
      <SetupItem
        id="meaning"
        on={on}
        setup={setup}
        title={here ? t`Search by meaning` : t`Your sources were searched by words only`}
        ready={
          <Trans>
            Your passages are being prepared while you work. Then ask again: it looks for the
            meaning too.
          </Trans>
        }
        offer={{
          why: t`Search by meaning also finds what is said in other words, or in another language.`,
          onLater: later,
        }}
      />
    </ul>
  );
}
