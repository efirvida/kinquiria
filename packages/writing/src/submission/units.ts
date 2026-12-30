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
  ohm: "Ω",
  radian: "rad",
  per: "/",
  square: "",
  squared: "2",
  cubed: "3",
};
/** What each unit is in those of the SI: its size, and the power of each base. A share or an angle is only itself. */
type Unit = readonly [size: number, bases: Readonly<Record<string, number>>];
const SCALED: Readonly<Record<string, Unit>> = {
  m: [1, { m: 1 }],
  g: [1e-3, { kg: 1 }],
  s: [1, { s: 1 }],
  Hz: [1, { s: -1 }],
  N: [1, { kg: 1, m: 1, s: -2 }],
  Pa: [1, { kg: 1, m: -1, s: -2 }],
  J: [1, { kg: 1, m: 2, s: -2 }],
  W: [1, { kg: 1, m: 2, s: -3 }],
  V: [1, { kg: 1, m: 2, s: -3, A: -1 }],
  Ω: [1, { kg: 1, m: 2, s: -3, A: -2 }],
  A: [1, { A: 1 }],
  K: [1, { K: 1 }],
  mol: [1, { mol: 1 }],
  L: [1e-3, { m: 3 }],
  bar: [1e5, { kg: 1, m: -1, s: -2 }],
  T: [1, { kg: 1, s: -2, A: -1 }],
  eV: [1.602176634e-19, { kg: 1, m: 2, s: -2 }],
};
const SIZES: Readonly<Record<string, number>> = {
  G: 1e9,
  M: 1e6,
  k: 1e3,
  h: 1e2,
  d: 1e-1,
  c: 1e-2,
  m: 1e-3,
  µ: 1e-6,
  n: 1e-9,
  p: 1e-12,
};
const alone = (name: string): [string, Unit] => [name, [1, { [name]: 1 }]];
const KNOWN: ReadonlyMap<string, Unit> = new Map<string, Unit>([
  ...Object.entries(SCALED).flatMap(([name, [size, bases]]): [string, Unit][] =>
    Object.entries(SIZES).map(([prefix, by]) => [prefix + name, [size * by, bases]]),
  ),
  // After the ones with a prefix: min is a minute, and not a thousandth of an inch.
  ...Object.entries(SCALED),
  ["min", [60, { s: 1 }]],
  ["h", [3600, { s: 1 }]],
  ["d", [86400, { s: 1 }]],
  ["mrad", [1e-3, { rad: 1 }]],
  ...["%", "‰", "°C", "°F", "°", "dB", "rad", "ppm", "ppb"].map(alone),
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
    .replace(/−/g, "-")
    .replace(/°\s+(?=[CF](?![\p{L}]))/gu, "°");

interface Read {
  readonly size: number;
  readonly bases: ReadonlyMap<string, number>;
  /** As it is written, up to where the unit ends. */
  readonly said: string;
  /** Something that is part of it is no unit that is known: m/year. */
  readonly open: boolean;
}
const NAME = /^[^\s\d,;:.()[\]/·+-]+/;
/** The whole unit at the start of a text: kg m-3, W/(m K). A word that is no unit ends it. */
function unitAt(text: string): Read | undefined {
  const bases = new Map<string, number>();
  let size = 1;
  let at = 0;
  let end = 0;
  let sign = 1;
  let closed = true;
  let open = false;
  let unclear = false;
  for (;;) {
    const rest = text.slice(at);
    const gap = /^\s*(?:([·.])|(\/)\s*(\()?)?\s*/.exec(rest);
    const [between = "", dot, over, group] = gap ?? [];
    if (at === 0 && between.trim() !== "") return undefined;
    const name = NAME.exec(rest.slice(between.length))?.[0] ?? "";
    const unit = KNOWN.get(name);
    if (unit === undefined) {
      // What follows a bar or a point tight against letters belongs to the unit, whatever it is.
      open =
        at > 0 && ((over !== undefined && (name !== "" || group !== undefined)) || dot === "·");
      break;
    }
    // W/m2 K: whether K divides is not written.
    if (over === undefined && dot === undefined && closed && sign < 0) unclear = true;
    if (over !== undefined) {
      sign = -1;
      closed = group === undefined;
    } else if (closed) sign = 1;
    at += between.length + name.length;
    // m-30 is where a range begins, and no power.
    const power = /^[+-]?\d+(?![\d.,]*\d)/.exec(text.slice(at))?.[0];
    const by = power === undefined || Math.abs(Number(power)) > 6 ? 1 : Number(power);
    if (power !== undefined && Math.abs(Number(power)) <= 6) at += power.length;
    size *= unit[0] ** (sign * by);
    for (const [base, exponent] of Object.entries(unit[1]))
      bases.set(base, (bases.get(base) ?? 0) + exponent * sign * by);
    if (!closed && /^\s*\)/.test(text.slice(at))) {
      at += (/^\s*\)/.exec(text.slice(at)) as RegExpExecArray)[0].length;
      closed = true;
      sign = 1;
    }
    end = at;
  }
  return end === 0
    ? undefined
    : { size, bases, said: text.slice(0, end).trim(), open: open || unclear };
}
const sameKind = (one: Read, other: Read): boolean =>
  [...new Set([...one.bases.keys(), ...other.bases.keys()])].every(
    (base) => (one.bases.get(base) ?? 0) === (other.bases.get(base) ?? 0),
  );

/**
 * What follows a number, against the unit it should have; nothing when no unit follows, or when it is not known whole.
 * `kind`: whether both measure the same thing, as kPa and MPa do.
 */
export function unitBeside(
  after: string,
  unit: string,
):
  | { readonly same: true }
  | { readonly same: false; readonly said: string; readonly kind: boolean }
  | undefined {
  const wanted = plain(unit).trim();
  // \SI{27}{\mega\pascal}: the unit is the next argument.
  const next = plain(after.slice(0, 80).replace(/^\s*\}\s*(?=\{)/, "")).trimStart();
  if (wanted === "" || next === "") return undefined;
  const mine = unitAt(wanted);
  if (mine === undefined || mine.open || mine.said.length < wanted.length)
    // A unit of the author's own: cycles.
    return next.startsWith(wanted) &&
      !/^\s?[\p{L}\d/·^(-]/u.test(next.slice(wanted.length).replace(/^\s(?=\p{L})/u, ","))
      ? { same: true }
      : undefined;
  const read = unitAt(next);
  if (read === undefined || read.open) return undefined;
  const kind = sameKind(mine, read);
  return kind && Math.abs(mine.size / read.size - 1) < 1e-9
    ? { same: true }
    : { same: false, said: read.said, kind };
}
