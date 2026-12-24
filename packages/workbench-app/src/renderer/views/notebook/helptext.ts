/** What the kernel answers about a name (Jupyter's Shift+Tab), taken apart: how it is called and what it does. */
export interface HelpText {
  readonly signature: string | undefined;
  /** The first paragraph of the documentation: what is shown first. */
  readonly brief: string | undefined;
  /** All of it, as the kernel wrote it. */
  readonly whole: string;
}

const HEAD = /^(?:Init )?(?:Call )?(?:Signature|Definition):[ \t]*/m;
const DOC = /^(?:Init |Class |Call )?[Dd]ocstring:[ \t]*\n?/m;
/** A field of the kernel's own page after the documentation (`File:`, `Type:`…). */
const FIELD =
  /^(?:File|Type|Subclasses|String form|Length|Source|Init docstring|Class docstring):/m;

/** Pure. A text the kernel wrote in another shape is shown whole. */
export function helpText(text: string): HelpText {
  const whole = text.trim();
  const head = HEAD.exec(whole);
  const doc = DOC.exec(whole);
  const signature =
    head === null
      ? undefined
      : (whole
          .slice(head.index + head[0].length, doc === null ? undefined : doc.index)
          .split(FIELD)[0]
          ?.replace(/\s*\n\s*/g, " ")
          .trim() ?? undefined);
  const body = doc === null ? undefined : whole.slice(doc.index + doc[0].length).split(FIELD)[0];
  const brief = body
    ?.trim()
    .split(/\n\s*\n/)
    .slice(0, 2)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    signature: signature === "" ? undefined : signature,
    brief: brief === "" ? undefined : brief,
    whole,
  };
}
