import { clock, when } from "../../ui/when";

/** A time of the clock, with its day when it is another one. */
export const hourOf = (iso: string): string => {
  const at = new Date(iso);
  return at.toDateString() === new Date().toDateString() ? clock(at) : when(iso);
};
