/** The row time of the side panel: "now", "5 min", "1 h", "2 d", then days. */
export function sessionWhen(createdAt: string, now: Date = new Date()): string {
  const then = new Date(createdAt);
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / (24 * 60))} d`;
}

/** "hh:mm" of a time, as the mockup's "Started 10:42". */
export function clock(createdAt: string): string {
  const then = new Date(createdAt);
  if (Number.isNaN(then.getTime())) return "";
  return then.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
}
