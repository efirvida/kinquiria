/** The dialogs of a project that can be asked for from any place: to make one, and to change to another. App.tsx shows them. */
export type ProjectAsk = "new" | "selector";
const EVENT = "kinquiria-project";
export const askProject = (what: ProjectAsk): void => {
  window.dispatchEvent(new CustomEvent<ProjectAsk>(EVENT, { detail: what }));
};
export function onProjectAsk(show: (what: ProjectAsk) => void): () => void {
  const heard = (event: Event) => show((event as CustomEvent<ProjectAsk>).detail);
  window.addEventListener(EVENT, heard);
  return () => window.removeEventListener(EVENT, heard);
}
