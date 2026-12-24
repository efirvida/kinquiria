/**
 * The package another view asks the environments page to look for (a cell that did not find it). The route is a bare hash, so the name
 * travels here; the page takes it when it opens.
 */
let wanted: string | undefined;
export const goAdd = (name: string): void => {
  wanted = name;
};
export const takeWanted = (): string | undefined => {
  const name = wanted;
  wanted = undefined;
  return name;
};
