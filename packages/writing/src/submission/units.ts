/**
 * The unit beside a number of the text and the one its table gives (ADR-0079 decision 5, ADR-0095). Two units that are only
 * written in another way are the same; a word that is no unit says nothing, so it is not counted as one.
 */

const PREFIXES: Readonly<Record<string, string>> = {
  giga: "G",
  mega: "M",
  kilo: "k",
  hecto: "h",
  deci: "d",
  centi: "c",
  milli: "m",
  micro: "µ",
  nano: "n",
  pico: "p",
};
const NAMES: Readonly<Record<string, string>> = {
  metre: "m",
  meter: "m",
  gram: "g",
  kilogram: "kg",
  second: "s",
  minute: "min",
  hour: "h",
  hertz: "Hz",
  newton: "N",
  pascal: "Pa",
  joule: "J",
  watt: "W",
  volt: "V",
  ampere: "A",
  kelvin: "K",
  mole: "mol",
  litre: "L",
  liter: "L",
  bar: "bar",
  tesla: "T",
  electronvolt: "eV",
  decibel: "dB",
  percent: "%",
  celsius: "°C",
  degreeCelsius: "°C",
  degree: "°",
  radian: "rad",
  per: "/",
  square: "",
  squared: "2",
  cubed: "3",
};
const SCALED = "m g s Hz N Pa J W V A mol L bar T eV".split(" ");
const KNOWN = new Set([
  ...SCALED,
  ...SCALED.flatMap((unit) => Object.values(PREFIXES).map((prefix) => prefix + unit)),
  ..."% ‰ K °C °F ° min h d dB rad mrad ppm ppb Ω kΩ MΩ".split(" "),
]);

/** Without TeX and with one way to write each sign; `\mega\pascal` is MPa. */
const plain = (text: string): string =>
  text
    .replace(/\\(?:mathrm|text|textrm|textup|mbox|unit|si)\s*(?=\{)/g, "")
    .replace(/\\([A-Za-z]+)\s*/g, (whole, name: string) =>
      name === "circ"
        ? "°"
        : name === "mu"
          ? "µ"
          : name === "cdot" || name === "times"
            ? "·"
            : (PREFIXES[name] ?? NAMES[name] ?? whole),
    )
    .replace(/\\%/g, "%")
    .replace(/\\[,;:! ]|~/g, " ")
    .replace(/[{}$^]/g, "")
    .replace(/μ/g, "µ")
    .replace(/²/g, "2")
    .replace(/³/g, "3")
    .replace(/−/g, "-");
const firstOf = (text: string): string => /^[^\s,;:.()[\]/·-]+/.exec(text)?.[0] ?? "";
/** The first unit of a word, without its power: mm of mm2. */
const known = (text: string): boolean => KNOWN.has(firstOf(text).replace(/\d+$/, ""));

/** What follows a number, against the unit it should have; nothing when no unit follows. */
export function unitBeside(
  after: string,
  unit: string,
): { readonly same: true } | { readonly same: false; readonly said: string } | undefined {
  const wanted = plain(unit).trim();
  // \SI{27}{\mega\pascal}: the unit is the next argument.
  const next = plain(after.slice(0, 80).replace(/^\s*\}\s*(?=\{)/, "")).trimStart();
  const tight = (text: string) => text.replace(/\s+/g, "");
  if (wanted === "" || next === "") return undefined;
  if (next.startsWith(wanted) && !/^[\p{L}\d]/u.test(next.slice(wanted.length)))
    return { same: true };
  const words = next.split(/(?<=\S)(?=\s)/).slice(0, 4);
  if (words.some((_, i) => tight(words.slice(0, i + 1).join("")) === tight(wanted)))
    return { same: true };
  return known(next) && known(wanted) ? { same: false, said: firstOf(next) } : undefined;
}
