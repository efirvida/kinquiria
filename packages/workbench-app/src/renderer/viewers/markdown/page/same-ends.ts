/** How many of two lists are the same at their start, and at their end without counting those twice. */
export function sameEnds<A, B>(
  was: readonly A[],
  now: readonly B[],
  same: (one: A, other: B) => boolean,
): { readonly head: number; readonly tail: number } {
  const most = Math.min(was.length, now.length);
  let head = 0;
  while (head < most && same(was[head] as A, now[head] as B)) head++;
  let tail = 0;
  while (
    tail < most - head &&
    same(was[was.length - 1 - tail] as A, now[now.length - 1 - tail] as B)
  )
    tail++;
  return { head, tail };
}
