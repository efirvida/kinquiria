/** The chords of the keyboard: how they are written, heard and pressed. */

/** A chord as it is written on the screen: `Ctrl+Alt+B`, `F2`. */
export type Chord = string;

const NAMED: Readonly<Record<string, readonly [key: string, code: string, keyCode: number]>> = {
  Enter: ["Enter", "Enter", 13],
  Tab: ["Tab", "Tab", 9],
  Backspace: ["Backspace", "Backspace", 8],
  Space: [" ", "Space", 32],
  Del: ["Delete", "Delete", 46],
  PgUp: ["PageUp", "PageUp", 33],
  PgDn: ["PageDown", "PageDown", 34],
  Home: ["Home", "Home", 36],
  End: ["End", "End", 35],
  "↑": ["ArrowUp", "ArrowUp", 38],
  "↓": ["ArrowDown", "ArrowDown", 40],
  "←": ["ArrowLeft", "ArrowLeft", 37],
  "→": ["ArrowRight", "ArrowRight", 39],
  ",": [",", "Comma", 188],
  ".": [".", "Period", 190],
  "/": ["/", "Slash", 191],
  "\\": ["\\", "Backslash", 220],
  "-": ["-", "Minus", 189],
  "=": ["=", "Equal", 187],
  ";": [";", "Semicolon", 186],
  "'": ["'", "Quote", 222],
  "[": ["[", "BracketLeft", 219],
  "]": ["]", "BracketRight", 221],
  "`": ["`", "Backquote", 192],
};
const NAME_OF = new Map(Object.entries(NAMED).map(([name, [key]]) => [key, name]));

type Pressed = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** What was pressed; nothing while only Ctrl, Alt or Shift is down. */
export function chordOf(event: Pressed): Chord | undefined {
  const { key, code } = event;
  // With Alt or another alphabet a letter key gives another sign: then it is the letter of its place.
  const letter = /^[a-z]$/i.test(key) ? key : /^Key([A-Z])$/.exec(code)?.[1];
  // Shift turns a digit and a sign into another one, and the chord is written with the one of the key.
  const digit = /^[0-9]$/.test(key) ? key : /^Digit([0-9])$/.exec(code)?.[1];
  const ofPlace = Object.entries(NAMED).find(([, [, place]]) => place === code)?.[0];
  const name =
    NAME_OF.get(key) ??
    (/^F\d{1,2}$/.test(key) ? key : undefined) ??
    letter?.toUpperCase() ??
    digit ??
    ofPlace;
  if (name === undefined) return undefined;
  return [
    ...(event.ctrlKey || event.metaKey ? ["Ctrl"] : []),
    ...(event.altKey ? ["Alt"] : []),
    ...(event.shiftKey ? ["Shift"] : []),
    name,
  ].join("+");
}

const partsOf = (chord: Chord): { mods: Set<string>; name: string } => {
  const at = chord.lastIndexOf("+", chord.length - 2);
  return { mods: new Set(chord.slice(0, Math.max(0, at)).split("+")), name: chord.slice(at + 1) };
};

/** Keys that a command can have: those that write nothing by themselves. */
export function canBeKeys(chord: Chord): boolean {
  const { mods, name } = partsOf(chord);
  return mods.has("Ctrl") || mods.has("Alt") || /^F\d/.test(name);
}

/** The press of a chord, as the keyboard would tell it. */
export function pressOf(chord: Chord): KeyboardEventInit {
  const { mods, name } = partsOf(chord);
  const shiftKey = mods.has("Shift");
  const f = /^F(\d{1,2})$/.exec(name)?.[1];
  const [key, code, keyCode] =
    NAMED[name] ??
    (f !== undefined
      ? [name, name, 111 + Number(f)]
      : /^\d$/.test(name)
        ? [name, `Digit${name}`, name.charCodeAt(0)]
        : [shiftKey ? name : name.toLowerCase(), `Key${name}`, name.charCodeAt(0)]);
  return {
    key: name === "-" && shiftKey ? "_" : key,
    code,
    keyCode,
    which: keyCode,
    ctrlKey: mods.has("Ctrl"),
    altKey: mods.has("Alt"),
    shiftKey,
    bubbles: true,
    cancelable: true,
    composed: true,
  };
}
