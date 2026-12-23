/** How long ago a time was, as the app says it: "just now", "5 min ago", "3 h ago", "2 days ago". */
export function relativeTime(ts: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

/** The age a table cell has room for: "20 m", "3 h", "2 d". */
export function shortAge(ts: string): string {
  const minutes = Math.max(1, Math.floor((Date.now() - Date.parse(ts)) / 60000));
  if (minutes < 60) return `${minutes} m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} d`;
}
