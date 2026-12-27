/** The flow of a systematic review as a figure and as rows, counted from its records (ADR-0019 decisions 6 and 7). */
import type { Flow as CountedFlow, StageCounts } from "@kinquiria/harness";
import { xmlText } from "./svg-part.js";
import { listed, type ReviewWords, sourceName } from "./systematic-words.js";

/** The counts of the records, and how many of the included works were retracted. */
type Flow = CountedFlow & { readonly retracted: number };
interface Count {
  readonly n: number;
  readonly words: string;
  /** A part of the number above it. */
  readonly part?: true;
}
interface Step {
  readonly main: Count;
  readonly note?: string;
  readonly aside: readonly Count[];
  /** What the numbers do not have, in words. */
  readonly gaps?: readonly string[];
}

/** The steps from what was found to what was included. A reason whose criterion the protocol no longer has keeps its id. */
export function flowSteps(
  flow: Flow,
  criteria: readonly { readonly id: string; readonly text: string }[],
  words: ReviewWords,
): readonly Step[] {
  const { abstract, full } = flow;
  const reasons = ({ excludedBy }: StageCounts): Count[] =>
    excludedBy.map(({ criterion, count }) => ({
      n: count,
      words: `${count} ${criteria.find(({ id }) => id === criterion)?.text ?? criterion}`,
      part: true,
    }));
  const one = (n: number, say: (n: number) => string): Count => ({ n, words: say(n) });
  const rest = (n: number, say: (n: number) => string): Count[] => (n === 0 ? [] : [one(n, say)]);
  const read = full.todo + full.conflict + full.unclear + full.include + full.exclude;
  return [
    {
      main: one(flow.found, words.found),
      ...(flow.bySource.length === 0
        ? {}
        : {
            note: listed(
              flow.bySource.map(({ provider, kept }) => `${sourceName(provider)} ${kept}`),
              words,
            ),
          }),
      aside: [],
      gaps: [
        ...flow.notRead.map(({ provider, returned, total }) =>
          words.notRead(sourceName(provider), returned, total),
        ),
        ...flow.silent.map(({ provider }) => words.silent(sourceName(provider))),
      ],
    },
    {
      main: one(flow.different, words.different),
      aside: [
        one(flow.twice, words.twice),
        ...rest(
          flow.elsewhere.reduce((sum, { count }) => sum + count, 0),
          words.elsewhere,
        ),
        ...flow.elsewhere.map(({ from, count }) => ({
          ...one(count, words.from[from]),
          part: true as const,
        })),
      ],
    },
    {
      main: one(flow.different - abstract.todo, words.screened),
      aside: [
        one(abstract.exclude, words.excluded),
        ...reasons(abstract),
        ...rest(abstract.unclear, words.unclear),
        ...rest(abstract.todo, words.undecided),
        ...rest(abstract.conflict, words.conflict),
      ],
    },
    { main: one(abstract.include, words.toRead), aside: [one(flow.noText, words.noText)] },
    {
      main: one(read, words.read),
      aside: [
        one(full.exclude, words.excluded),
        ...reasons(full),
        ...rest(read - full.exclude - full.include, words.undecided),
      ],
    },
    { main: one(full.include, words.included), aside: rest(flow.retracted, words.retracted) },
  ];
}

/** The numbers of the flow as a table: the step, what is counted and how many. */
export function flowRows(steps: readonly Step[]): string[][] {
  return steps.flatMap(({ main, aside }) =>
    [main, ...aside].map(({ n, words }) => [
      main.words.slice(String(main.n).length).trim(),
      words.slice(String(n).length).trim(),
      String(n),
    ]),
  );
}

const LEFT = 270;
const GAP = 44;
const RIGHT = 326;
const WIDTH = LEFT + GAP + RIGHT;
const PAD = 12;
const LINE = 17;
const INK = "#1a1a1a";
const MUTED = "#555555";

function wrapped(text: string, width: number, size: number): string[] {
  const most = Math.max(8, Math.floor(width / (size * 0.54)));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line !== "" && line.length + word.length + 1 > most) {
      lines.push(line);
      line = word;
    } else line = line === "" ? word : `${line} ${word}`;
  }
  return line === "" ? lines : [...lines, line];
}

interface Line {
  readonly text: string;
  readonly size: number;
  readonly dx: number;
  readonly strong?: boolean;
  readonly muted?: boolean;
}
const linesOf = (
  text: string,
  width: number,
  look: Omit<Line, "text" | "dx"> & { readonly dx?: number },
): Line[] =>
  wrapped(text, width - (look.dx ?? 0), look.size).map((one) => ({ dx: 0, ...look, text: one }));

/** The figure, black on white for a page. `around`: its title and its caption, for a picture that leaves alone. */
export function flowPicture(
  steps: readonly Step[],
  around?: { readonly title: string; readonly caption: string },
): { readonly svg: string; readonly width: number; readonly height: number } {
  const out: string[] = [];
  const write = (lines: readonly Line[], x: number, top: number) => {
    lines.forEach(({ text, size, dx, strong, muted }, index) => {
      out.push(
        `<text x="${x + dx}" y="${top + 13 + index * LINE}" font-size="${size}"${strong ? ' font-weight="600"' : ""} fill="${muted ? MUTED : INK}">${xmlText(text)}</text>`,
      );
    });
  };
  const box = (x: number, y: number, width: number, height: number) =>
    out.push(
      `<rect x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${height - 1}" fill="none" stroke="${INK}"/>`,
    );
  const arrow = (x: number, y: number, toX: number, toY: number) => {
    const down = x === toX;
    const head = down
      ? `M${x - 4} ${toY - 7}L${x} ${toY}L${x + 4} ${toY - 7}Z`
      : `M${toX - 7} ${y - 4}L${toX} ${y}L${toX - 7} ${y + 4}Z`;
    out.push(
      `<path d="M${x} ${y}L${down ? x : toX - 6} ${down ? toY - 6 : y}" stroke="${INK}" fill="none"/><path d="${head}" fill="${INK}"/>`,
    );
  };
  const edge = around === undefined ? 1 : 24;
  let y = edge;
  if (around !== undefined) {
    const title = linesOf(around.title, WIDTH, { size: 15, strong: true });
    write(title, edge, y);
    y += title.length * LINE + 12;
  }
  steps.forEach(({ main, note, aside, gaps = [] }, index) => {
    const left = [
      ...linesOf(main.words, LEFT - 2 * PAD, { size: 13, strong: true }),
      ...(note === undefined ? [] : linesOf(note, LEFT - 2 * PAD, { size: 11, muted: true })),
    ];
    const right = [
      ...aside.flatMap(({ words, part }) =>
        linesOf(words, RIGHT - 2 * PAD, { size: 12, dx: part ? 14 : 0 }),
      ),
      ...gaps.flatMap((words) => linesOf(words, RIGHT - 2 * PAD, { size: 11, muted: true })),
    ];
    const mainHeight = left.length * LINE + 2 * PAD - 2;
    const asideHeight = right.length === 0 ? 0 : right.length * LINE + 2 * PAD - 2;
    box(edge, y, LEFT, mainHeight);
    write(left, edge + PAD, y + PAD - 2);
    if (right.length > 0) {
      const x = edge + LEFT + GAP;
      box(x, y, RIGHT, asideHeight);
      write(right, x + PAD, y + PAD - 2);
      arrow(edge + LEFT, y + Math.min(mainHeight, asideHeight) / 2, x, 0);
    }
    const next = y + Math.max(mainHeight, asideHeight) + 26;
    if (index < steps.length - 1) arrow(edge + LEFT / 2, y + mainHeight, edge + LEFT / 2, next);
    y = index < steps.length - 1 ? next : y + Math.max(mainHeight, asideHeight);
  });
  if (around !== undefined) {
    const caption = linesOf(around.caption, WIDTH, { size: 11, muted: true });
    write(caption, edge, y + 12);
    y += 12 + caption.length * LINE;
  }
  const width = WIDTH + 2 * edge;
  const height = Math.ceil(y + edge);
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Helvetica, Arial, sans-serif"><rect width="100%" height="100%" fill="#ffffff"/>${out.join("")}</svg>`,
  };
}
