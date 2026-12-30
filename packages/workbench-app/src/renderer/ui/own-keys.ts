import { getAppearance } from "../appearance/appearance";
import { type Chord, canBeKeys, chordOf, pressOf } from "./chords";

/**
 * The keys a person changed (Settings › Manuscript and LaTeX › Keyboard). The application is written with its original keys
 * everywhere; this is the one place that knows of others. It hears every key first: the new keys of a command arrive to the
 * rest as its original ones, and the original ones of a command that was moved do nothing.
 */

/** The keys a command has now, for those it was made with. */
export const keysNow = (original: Chord): Chord => getAppearance().keys[original] ?? original;
/** The keys in brackets at the end of a tip, as they are now: `Save (Ctrl+S)`. */
export const tipNow = (tip: string): string =>
  tip.replace(/\(([^()]+)\)$/, (_, keys: string) => `(${keysNow(keys)})`);

/** What an editor with the keys of another program does with a press before the application hears it. */
type Taker = (event: KeyboardEvent) => boolean;
const takers = new Map<Element, Taker>();
export function takeKeysFirst(node: Element, take: Taker): () => void {
  takers.set(node, take);
  return () => void takers.delete(node);
}

let asked: ((chord: Chord) => void) | undefined;
/** While a person says which keys they want, no key does anything else; Tab, Enter and Escape alone still do. */
export function askForKeys(hear: (chord: Chord) => void): () => void {
  asked = hear;
  return () => {
    if (asked === hear) asked = undefined;
  };
}

const ours = new WeakSet<Event>();

function onKeyDown(event: KeyboardEvent): void {
  if (ours.has(event) || event.isComposing) return;
  const stop = () => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const chord = chordOf(event);
  if (asked !== undefined) {
    if (chord === undefined || !canBeKeys(chord)) return;
    stop();
    asked(chord);
    return;
  }
  const { target } = event;
  if (target instanceof Element)
    for (const [node, take] of takers)
      if (node.contains(target) && take(event)) {
        stop();
        return;
      }
  const { keys } = getAppearance();
  if (chord === undefined) return;
  const original = Object.keys(keys).find((one) => keys[one] === chord);
  if (original === undefined) {
    if (keys[chord] !== undefined) stop();
    return;
  }
  stop();
  const press = new KeyboardEvent("keydown", pressOf(original));
  ours.add(press);
  (target ?? window).dispatchEvent(press);
}

/** Before anything else listens to the keyboard. */
export const hearKeysFirst = (): void => window.addEventListener("keydown", onKeyDown, true);
