/** What this computer remembers of a project between two times it is open: its tabs, what was read last. Never the only copy. */
const keyOf = (project: string, what: string) => `kinquiria.${what}:${project}`;

/** What is kept, or nothing: whoever reads it checks that it is what they expect. */
export function remembered(project: string, what: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(keyOf(project, what)) ?? "null");
  } catch {
    return null;
  }
}

export function remember(project: string, what: string, value: unknown): void {
  try {
    localStorage.setItem(keyOf(project, what), JSON.stringify(value));
  } catch {
    // Without storage it lasts until the window closes.
  }
}
