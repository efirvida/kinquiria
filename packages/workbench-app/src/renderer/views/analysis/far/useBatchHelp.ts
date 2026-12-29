import type { Methods } from "@kinquiria/workbench-server/protocol";
import { msg } from "@lingui/core/macro";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useBridge, useRequest } from "../../../bridge/bridge";
import { i18n } from "../../../i18n/language";
import { saySentence } from "../../../i18n/server-said";
import { when } from "../../../ui/when";
import type { TextHelp } from "../../../viewers/types";
import { whole } from "../../computers/words";
import { type BatchKnown, checkBatch, completeBatch } from "./batch-help";
import type { Folder } from "./useFarFolders";

type Words = Methods["folders.words"]["result"];
export type ModulesThere = Methods["folders.modules"]["result"];
/** What is older is asked again, in the background: the queues are asked in a moment, and the modules can take long. */
const WORDS_MS = 60 * 60_000;
const MODULES_MS = 24 * WORDS_MS;

/** What is known of a computer, as the editor uses it. */
function useKnownHelp(
  computer: string,
  words: Words["words"],
  modules: ModulesThere["modules"],
  loaded: readonly string[],
  at: string | undefined,
): TextHelp {
  const known = useMemo(
    (): BatchKnown => ({
      computer,
      words: words && {
        ...words,
        options: words.options.map((one) => ({ ...one, about: saySentence(one.about) })),
      },
      modules,
      loaded,
      inWords: whole,
      asked: at === undefined ? "" : i18n._(msg`Asked ${{ at: when(at) }}`),
    }),
    [computer, words, modules, loaded, at],
  );
  const complete = useCallback(
    async (source: string, cursor: number) => completeBatch(source, cursor, known),
    [known],
  );
  // It is there from the first moment, though it knows nothing yet: the editor is not made again when the answer comes.
  return useMemo(
    (): TextHelp => ({
      languages: ["shell"],
      complete,
      check: (source) => checkBatch(source, known),
    }),
    [known, complete],
  );
}

const NO_MODULES: readonly string[] = [];
/**
 * The same for the scripts of the project, when one computer of its folders has a queue: with two, a script does not say for which
 * one it is. It is what was learnt in those folders; opening a file of the project asks nothing of another computer.
 */
export function useProjectBatchHelp(asked: boolean): TextHelp {
  const known = useRequest("folders.known", asked ? {} : null).data?.computers;
  const only = known?.length === 1 ? known[0] : undefined;
  return useKnownHelp(
    only?.computer ?? "",
    only?.words,
    only?.modules,
    only?.loaded ?? NO_MODULES,
    only?.at,
  );
}

/** What the computer of a folder is known to have, for who writes a batch script. With no answer, the last one that there was. */
export function useBatchHelp(
  folder: Folder,
  modules: ModulesThere | undefined,
  onModules: (found: ModulesThere) => void,
): {
  /** It has a queue, so a batch script can be begun. */
  readonly batches: boolean;
  readonly help: TextHelp;
} {
  const bridge = useBridge();
  const { id, computer, modules: loaded } = folder;
  const [words, setWords] = useState<Words>();
  useEffect(() => {
    let over = false;
    const ask = async <T extends { readonly at: string }>(
      get: (again: boolean) => Promise<T>,
      oldest: number,
      set: (found: T) => void,
    ) => {
      const kept = await get(false);
      if (over) return;
      set(kept);
      if (Date.now() - Date.parse(kept.at) < oldest) return;
      const found = await get(true);
      if (!over) set(found);
    };
    // Without them it is an editor as any other: what does not answer is said by the files.
    const no = () => undefined;
    ask((again) => bridge.request("folders.words", { id, again }), WORDS_MS, setWords)
      .catch(no)
      .then(() =>
        ask((again) => bridge.request("folders.modules", { id, again }), MODULES_MS, onModules),
      )
      .catch(no);
    return () => {
      over = true;
    };
  }, [bridge, id, onModules]);
  const help = useKnownHelp(
    computer,
    words?.words,
    modules?.modules,
    loaded,
    words?.at ?? modules?.at,
  );
  return { batches: words?.words !== undefined, help };
}
