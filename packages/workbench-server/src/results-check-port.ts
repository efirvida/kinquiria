import type { ResultsCheckPort, ResultsCheckRead } from "@kinquiria/harness";
import { domainAsync } from "./errors.js";
import type { ResultsCheckService } from "./results-check.js";

/** Rows of a table that differ which the agent is given; the person sees all of them. */
const MOST_CHANGED = 12;

/** The agent's port over the run of everything (ADR-0043 as amended). */
export function createResultsCheckPort(check: ResultsCheckService): ResultsCheckPort {
  /** What differs in a table: `-0.097 -> -0.096`, in the rows that changed. */
  const rowsOf = async (path: string) => {
    const { table, apart } = await check.other(path);
    if (table === undefined || apart === true) return {};
    const text = ({ text, was }: { text: string; was?: string | undefined }) =>
      was === undefined ? text : `${was} -> ${text}`;
    const rows = table.rows
      .filter(({ cells, only }) => only !== undefined || cells.some(({ was }) => was !== undefined))
      .slice(0, MOST_CHANGED)
      .map(({ cells, only }) => [
        ...cells.map(text),
        ...(only === undefined ? [] : [only === "newer" ? "(new row)" : "(gone)"]),
      ]);
    return rows.length === 0 ? {} : { columns: table.header, rows };
  };
  const read = async (): Promise<ResultsCheckRead> => {
    const { analyses, reason, last } = await check.read();
    return {
      analyses: analyses.map(({ path }) => path),
      results: analyses.reduce((sum, { results }) => sum + results.length, 0),
      ...(reason === undefined ? {} : { unavailable: reason }),
      ...(last === undefined
        ? {}
        : {
            last: {
              ...last,
              analyses: await Promise.all(
                last.analyses.map(async (one) => ({
                  ...one,
                  results: await Promise.all(
                    one.results.map(async ({ path, keptAt: _keptAt, ...result }) => ({
                      ...result,
                      ...(result.outcome === "different" && result.type === "table"
                        ? await rowsOf(path)
                        : {}),
                    })),
                  ),
                })),
              ),
            },
          }),
    };
  };
  return {
    read: () => domainAsync(read),
    run: (signal) =>
      domainAsync(async () => {
        const stop = () => void check.stop();
        signal?.addEventListener("abort", stop, { once: true });
        try {
          await check.start();
          await check.ended();
        } finally {
          signal?.removeEventListener("abort", stop);
        }
        return read();
      }),
  };
}
