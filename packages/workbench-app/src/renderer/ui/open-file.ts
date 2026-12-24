/** A file that is made in one place and worked on in Files: the place asks, and the application opens it there. */
const EVENT = "kinquiria-file";

export const openInFiles = (path: string): void => {
  window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: path }));
};
export function onOpenFile(open: (path: string) => void): () => void {
  const listener = (event: Event) => open((event as CustomEvent<string>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
