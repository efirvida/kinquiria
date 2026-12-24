import { useEffect, useRef, useState } from "react";
import type { ForYou, ForYouItem } from "./useForYou";

/**
 * When work of "For you" began to run or ended, for the time at its right. The server does not keep it,
 * so only what arrives while this window is open has one; what was already there is drawn without a time, never with a
 * wrong one.
 */
export function useTimes(list: ForYou): ForYou {
  const known = useRef<Map<string, number | undefined>>(undefined);
  const [, draw] = useState(0);
  const groups: [string, readonly ForYouItem[]][] = [
    ["run", list.run],
    ["end", list.earlier],
  ];
  const keys = groups.flatMap(([group, items]) => items.map(({ key }) => `${group} ${key}`));
  const now = keys.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `now` stands for the keys
  useEffect(() => {
    if (!list.ready) return;
    const before = known.current;
    known.current = new Map(
      keys.map((key) => [
        key,
        before === undefined ? undefined : before.has(key) ? before.get(key) : Date.now(),
      ]),
    );
    if (keys.some((key) => !before?.has(key))) draw((times) => times + 1);
  }, [now, list.ready]);
  const timed = (group: string, items: ForYouItem[]) =>
    items.map((item) => {
      const since = known.current?.get(`${group} ${item.key}`);
      return since === undefined || item.since !== undefined ? item : { ...item, since };
    });
  return {
    ...list,
    run: timed("run", list.run),
    earlier: timed("end", list.earlier),
  };
}
