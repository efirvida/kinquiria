/**
 * What the models used, by kind of work (Settings › Agent and models). One line is written for each answer of a model, in
 * a file for each month of the person's data folder: `usage/2026-12.jsonl`. A line has the kind of work, its tokens and, when
 * the catalogue of the provider gives a price, its cost in dollars: no text, no project, no name. What was used without a
 * price is told as such and never as free.
 */
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskUsage } from "@kinquiria/harness";
import type { AgentOptions } from "./agent-setup.js";
import { type Methods, WORK_KINDS, type WorkKind } from "./methods.js";

type Row = Methods["usage.month"]["result"]["rows"][number];
interface Line extends TaskUsage {
  readonly at: string;
  readonly work: WorkKind;
}

const isKind = (value: unknown): value is WorkKind => WORK_KINDS.includes(value as WorkKind);
const amount = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;
const two = (value: number) => String(value).padStart(2, "0");
/** The month and the day of the person's clock. */
const monthOf = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}`;
const dayOf = (at: Date) => `${monthOf(at)}-${two(at.getDate())}`;

function parsed(text: string): Line | undefined {
  try {
    const { at, work, tokens, cost } = JSON.parse(text) as Line;
    return isKind(work) && amount(tokens) && !Number.isNaN(Date.parse(at))
      ? { at, work, tokens, ...(amount(cost) ? { cost } : {}) }
      : undefined;
  } catch {
    // A line cut by a crash is not one.
    return undefined;
  }
}

export function createUsage(options: { readonly dir: string; readonly now: () => Date }) {
  const fileOf = (month: string) => join(options.dir, `${month}.jsonl`);

  function spent(work: WorkKind, used: TaskUsage): void {
    if (!amount(used.tokens)) return;
    const at = options.now();
    const line: Line = {
      at: at.toISOString(),
      work,
      tokens: used.tokens,
      ...(amount(used.cost) ? { cost: used.cost } : {}),
    };
    try {
      mkdirSync(options.dir, { recursive: true });
      appendFileSync(fileOf(monthOf(at)), `${JSON.stringify(line)}\n`, { mode: 0o600 });
    } catch {
      // Counting never stops the work it counts.
    }
  }

  function month(): Methods["usage.month"]["result"] {
    const at = options.now();
    const now = monthOf(at);
    const read = (path: string): string => {
      try {
        return readFileSync(path, "utf8");
      } catch {
        return "";
      }
    };
    const lines = read(fileOf(now))
      .split("\n")
      .flatMap((text) => parsed(text) ?? []);
    const rows = new Map<WorkKind, Row>();
    for (const { work, tokens, cost } of lines) {
      const row = rows.get(work) ?? { work, tokens: 0, unpriced: 0 };
      rows.set(work, {
        work,
        tokens: row.tokens + tokens,
        unpriced: row.unpriced + (cost === undefined ? tokens : 0),
        ...(cost === undefined && row.cost === undefined
          ? {}
          : { cost: (row.cost ?? 0) + (cost ?? 0) }),
      });
    }
    // The first month is counted from the day the counting began, not from its first day.
    let before = false;
    try {
      before = readdirSync(options.dir).some(
        (name) => /^\d{4}-\d\d\.jsonl$/.test(name) && name < now,
      );
    } catch {
      before = false;
    }
    const first = lines[0];
    return {
      from: before || first === undefined ? `${now}-01` : dayOf(new Date(first.at)),
      to: dayOf(at),
      rows: [...rows.values()].sort((a, b) => b.tokens - a.tokens),
    };
  }

  /**
   * The same agent, with what its models use counted: the answers of a conversation or a task go to its kind of work, and
   * those of a helper to the helper's. (What a review uses is told by the review, which knows who read and who judged.)
   */
  function counted(agent: AgentOptions): AgentOptions {
    return {
      ...agent,
      async createDriver(...asked) {
        const driver = await agent.createDriver(...asked);
        const [, , work = "conversation"] = asked;
        const helpers = new Map<string, { work: WorkKind; before: TaskUsage }>();
        driver.subscribe((event) => {
          if (event.type === "usage") spent(work, event);
          else if (event.type === "subagent_start") {
            if (!helpers.has(event.id))
              helpers.set(event.id, {
                work: isKind(event.work) ? event.work : work,
                before: { tokens: 0 },
              });
          } else if (event.type === "subagent_end" && event.tokens !== undefined) {
            // A task that goes on after its first end tells all it has used, not what is new.
            const one = helpers.get(event.id) ?? { work, before: { tokens: 0 } };
            const cost = (event.cost ?? 0) - (one.before.cost ?? 0);
            spent(one.work, { tokens: event.tokens - one.before.tokens, cost });
            helpers.set(event.id, {
              ...one,
              before: {
                tokens: event.tokens,
                ...(event.cost === undefined ? {} : { cost: event.cost }),
              },
            });
          }
        });
        return driver;
      },
    };
  }

  return { spent, month, counted };
}
export type Usage = ReturnType<typeof createUsage>;
