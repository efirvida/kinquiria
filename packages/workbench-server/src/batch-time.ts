/** How a script of a queue writes a time. Browser-safe: the server reads the queue with it, and the editor what is written. */

/** `4-00:00:00`: a time in whole minutes, never less than one. */
export const timeOf = (seconds: number): string => {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const days = Math.floor(minutes / 1440);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${days}-${two(Math.floor((minutes % 1440) / 60))}:${two(minutes % 60)}:00`;
};

/** `4-00:00:00`, `20:00`, `infinite`. */
export function secondsOf(text: string): number | undefined {
  const found = /^(?:(\d+)-)?(?:(\d+):)?(\d+)(?::(\d+))?(?:\.\d+)?$/.exec(text.trim());
  if (found === null) return undefined;
  const [, days, first, second = "0", third] = found;
  // With days, what comes is hours first; without them, `minutes:seconds` or `hours:minutes:seconds`.
  const [h, m, s] =
    third !== undefined
      ? [first, second, third]
      : days !== undefined
        ? first === undefined
          ? [second, "0", "0"]
          : [first, second, "0"]
        : first === undefined
          ? ["0", second, "0"]
          : ["0", first, second];
  return Number(days ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s);
}

/** A clock of there writes its time with no zone, so the zone (`-0300`) is asked too. */
export const clockOf = (zone: string | undefined) => {
  const found = /^([+-]\d\d)(\d\d)$/.exec(zone?.trim() ?? "");
  return (text: string | undefined): string | undefined =>
    found !== null && text !== undefined && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(text)
      ? new Date(`${text}${found[1]}:${found[2]}`).toISOString()
      : undefined;
};
