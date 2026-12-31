import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import { ofProject } from "./of-project";

/** What each page had when it was left, until the project is left. */
const left = ofProject(new Map<string, unknown>());

/**
 * A state that is as it was when the page comes back: whoever opens a text from a list and returns finds the list where it was.
 * `key` names the page and the part of it; without one it is an ordinary state.
 */
export function useLeft<T>(
  key: string | undefined,
  initial: T,
): readonly [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    key !== undefined && left.has(key) ? (left.get(key) as T) : initial,
  );
  useEffect(() => {
    if (key !== undefined) left.set(key, value);
  }, [key, value]);
  return [value, setValue];
}
