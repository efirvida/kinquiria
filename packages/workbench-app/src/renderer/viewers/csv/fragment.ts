/** Whole numbers as runs: [3, 4, 5, 9] is 3 to 5 and 9. */
function runs(numbers: readonly number[]): (readonly [number, number])[] {
  const out: [number, number][] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last !== undefined && n <= last[1] + 1) last[1] = Math.max(last[1], n);
    else out.push([n, n]);
  }
  return out;
}

/** Past this many places, a selection of rows that are far apart in the file says its first ones only. */
const MOST = 20;

/**
 * Cells of a table as an RFC 7111 fragment (`cell=3,2-7,4`), by their place in the file and not in the view: rows ordered or
 * filtered on screen may be apart in it. `rows` and `cols` count from 0, the header not being a row; in the fragment it is row 1.
 */
export function cellFragment(rows: readonly number[], cols: readonly number[]): string {
  const places = runs(rows).flatMap(([r0, r1]) =>
    runs(cols).map(([c0, c1]) => {
      const from = `${r0 + 2},${c0 + 1}`;
      return r0 === r1 && c0 === c1 ? from : `${from}-${r1 + 2},${c1 + 1}`;
    }),
  );
  return `cell=${places.slice(0, MOST).join(";")}`;
}
