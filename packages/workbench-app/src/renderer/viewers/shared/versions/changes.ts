import { changesBetween, type TextEdit } from "@kinquiria/formats";

/** What `then` had and `now` has not, as the edits of `now` that bring it back; spaces and empty lines alone are none. */
export const changesSince = (then: string, now: string): TextEdit[] =>
  changesBetween(now, then).filter(
    ({ from, to, text }) => `${now.slice(from, to)}${text}`.trim() !== "",
  );
