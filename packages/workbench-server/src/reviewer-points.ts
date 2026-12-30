/**
 * What reviewers wrote, as the points an answer goes through (ADR-0023, amendment of 2026-12-26). The words are theirs, whole and
 * in order; where the points cannot be told apart, everything a reviewer wrote is one point.
 */
import type { ProposalQuotes } from "@kinquiria/core";

export interface ReviewerPoint {
  /** The reviewer as the comments name them; absent when they name nobody. */
  readonly by?: string;
  /** Its number among the points of that reviewer, from 1. */
  readonly point: number;
  readonly text: string;
}

/** "Reviewer 1", "Referee #2:", "Comments from Reviewer B", "Revisor 2", "Associate Editor". What follows a colon is their text. */
const REVIEWER =
  /^[\s#*_]*(?:(?:comments|remarks|report|comentarios|informe)\s+(?:from|of|by|to|del?|de la)\s+(?:the\s+)?)?((?:reviewer|referee|revisora?|evaluadora?|[áa]rbitro)\s*(?:#|no\.?|n[.º°]*)?\s*(?:\d{1,2}|[A-Z])\b|(?:(?:associate|handling|academic)\s+)?editor(?:\s+asociado)?(?!\w))(?:['’]s)?\s*(?:comments|remarks|report)?[\s*_]*(?:[:.–—-]+[\s*_]*(.*))?$/i;
/** A heading between points: "Major comments", "Minor issues:". */
const PART =
  /^[\s#*_]*(?:major|minor|general|specific|other|detailed|mayores|menores|generales)?\s*(?:comments|points|concerns|issues|remarks|comentarios|observaciones)(?:\s+(?:mayores|menores|generales))?[\s*_:.]*$/i;
/** "1.", "(2)", "3)", "Comment 4:", "Q5.", "R1.6". */
const NUMBERED =
  /^\s*[*_]*(?:(?:comment|point|question|comentario|punto|pregunta|q|r\d+[.-])\s*#?\s*(\d{1,3})\s*[*_]*[.:)–—-]*|\(?(\d{1,3})\s*[.):])[*_]*(?=\s|$)\s*(.*)$/i;
const BULLET = /^(\s*)[-*•–·]\s+(.*)$/;

export function reviewerPoints(comments: string): ReviewerPoint[] {
  const sections: { by?: string; lines: string[] }[] = [{ lines: [] }];
  for (const line of comments.replace(/\r\n?/g, "\n").split("\n")) {
    const [, by, rest] = REVIEWER.exec(line) ?? [];
    if (by === undefined) sections.at(-1)?.lines.push(line);
    else sections.push({ by: by.replace(/\s+/g, " ").trim(), lines: rest ? [rest] : [] });
  }
  const count = new Map<string | undefined, number>();
  // Some editors number all the comments in one list: the first of a reviewer goes on from the last of the one before.
  let before = 0;
  return sections.flatMap(({ by, lines }) => {
    const { points, last } = pointsIn(lines, before);
    before = last;
    return points.map((text) => {
      const point = (count.get(by) ?? 0) + 1;
      count.set(by, point);
      return { ...(by === undefined ? {} : { by }), point, text };
    });
  });
}

function pointsIn(
  lines: readonly string[],
  before: number,
): { readonly points: string[]; readonly last: number } {
  const numbered = lines.some((line) => NUMBERED.test(line));
  const indents = lines.flatMap((line) => BULLET.exec(line)?.[1]?.length ?? []);
  const outer = Math.min(...indents);
  // A list that begins at one goes on from nobody's, and a line of its introduction can begin with the number that would
  // follow: two that follow before any one are of a list that goes on, which can have a small list inside.
  const numbers = lines.flatMap((line) => {
    const [, word, plain] = NUMBERED.exec(line) ?? [];
    const number = word ?? plain;
    return number === undefined ? [] : [Number(number)];
  });
  const first = numbers.indexOf(1);
  const head = first < 0 ? numbers : numbers.slice(0, first);
  const continues =
    before > 0 &&
    head.includes(before + 1) &&
    (first < 0 || head.indexOf(before + 2) > head.indexOf(before + 1));
  const points: string[][] = [[]];
  let last = 0;
  let highest = 0;
  for (const line of lines) {
    if (PART.test(line) && line.trim() !== "") {
      points.push([]);
      last = 0;
      continue;
    }
    const [, word, plain, rest = ""] = (numbered && NUMBERED.exec(line)) || [];
    const number = Number(word ?? plain);
    // The numbers go up one by one: a line that begins with a year or a table's number is not a point.
    const goesOn = continues && highest === 0 && number === before + 1;
    const again = number === 1 && !(continues && last > before);
    if (number === last + 1 || goesOn || (again && points.at(-1)?.at(-1)?.trim() === "")) {
      points.push([rest]);
      last = number;
      highest = Math.max(highest, number);
      continue;
    }
    const [, indent, words = ""] = (!numbered && BULLET.exec(line)) || [];
    if (indent?.length === outer) points.push([words]);
    else points.at(-1)?.push(line);
  }
  return {
    points: points.map((point) => point.join("\n").trim()).filter((point) => point !== ""),
    last: last === 0 ? before : last,
  };
}

/** Without what Markdown puts in a text to quote it, and with every space the same. */
const plain = (text: string): string =>
  text
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, "")
    .replace(/\\([\\`*_{}[\]()#+\-.!|~<>$%&])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** Which points the quotations of an answer do not have whole. */
export function quotesOf(answer: string, points: readonly ReviewerPoint[]): ProposalQuotes {
  let quoted = plain(
    answer
      .split("\n")
      .filter((line) => /^\s*>/.test(line))
      .join("\n"),
  );
  // The longest first, and each takes its words away: a short point is not found inside another one.
  const missing = [...points]
    .sort((a, b) => b.text.length - a.text.length)
    .filter(({ text }) => {
      const words = plain(text);
      const at = quoted.indexOf(words);
      if (at < 0) return true;
      quoted = `${quoted.slice(0, at)}\n${quoted.slice(at + words.length)}`;
      return false;
    });
  return {
    points: points.length,
    missing: points
      .filter((one) => missing.includes(one))
      .map(({ by, point }) => ({ ...(by === undefined ? {} : { by }), point })),
  };
}
