/** Durations the Notebook kernel settings show and take: stored as whole seconds, typed in the row's unit. */
export type DurationUnit = "s" | "min" | "h";

const SECONDS: Record<DurationUnit, number> = { s: 1, min: 60, h: 3600 };
const SUFFIXES: Record<string, DurationUnit> = { s: "s", sec: "s", min: "min", m: "min", h: "h" };

export type Parsed = { seconds: number } | { problem: string };

/** "30", "1.5", "90 s", "2h": a number in `unit`, or with its own unit. Never rounds: a fraction of a second is a problem. */
export function parseDuration(text: string, unit: DurationUnit): Parsed {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*([a-z]+)?\s*$/i.exec(text);
  const own = match?.[2] === undefined ? unit : SUFFIXES[match[2].toLowerCase()];
  if (match === null || own === undefined || match[1] === undefined)
    return { problem: "Enter a number, with s, min or h if it is not in the unit shown." };
  const seconds = Number(match[1].replace(",", ".")) * SECONDS[own];
  const whole = Math.round(seconds * 1e6) / 1e6;
  if (!Number.isInteger(whole)) return { problem: "Use a whole number of seconds." };
  return { seconds: whole };
}

/** The value in the row's unit when that is exact, otherwise in seconds, so what is shown always parses back to what is stored. */
export function formatDuration(
  seconds: number,
  unit: DurationUnit,
): { text: string; unit: DurationUnit } {
  return seconds % SECONDS[unit] === 0
    ? { text: String(seconds / SECONDS[unit]), unit }
    : { text: String(seconds), unit: "s" };
}
