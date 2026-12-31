/**
 * What a table says of one of its numbers: its unit, how sure it is and how many cases are behind it (ADR-0095). It is read from
 * the names of the columns and nothing is guessed: a column that is not known for what it is says nothing, and an interval whose
 * level the table does not write has none. Browser-safe.
 */
import { decimalsOf, isTableNumber, withDecimals } from "./table-number.js";

/** `±`: how sure, without saying in what sense. */
export type Spread = "±" | "se" | "sd";

export interface Beside {
  readonly unit?: string;
  readonly spread?: Spread;
  readonly uncertainty?: string;
  readonly low?: string;
  readonly high?: string;
  /** Of the interval, in per cent: "95". */
  readonly level?: string;
  readonly n?: string;
}

const PREFIXED =
  /^(?:[EPTGMkhdcmµμunpf]|da)?(?:m|g|s|K|mol|Hz|N|Pa|J|W|V|A|Ω|ohm|L|l|eV|Wh|Ah|bar|M|cal|Da|F|C|T|S|H|B|bp)$/;
const WHOLE =
  /^(?:%|‰|°|°C|°F|℃|rad|deg|min|h|d|days?|weeks?|months?|yr|years?|hours?|minutes?|seconds?|ppm|ppb|dB|px|rpm|in|ft|psi|ksi|lb|cycles?|días?|meses|años?|ciclos?|horas?|minutos?|segundos?)$/;
/** One letter that names other things in a table as often as it names a unit. */
const AMBIGUOUS = /^[MFCTSHBA]$/;
const POWER = /(?:\^?\{?[-−+]?\d\}?|[⁻⁺]?[¹²³⁴⁵⁶⁷⁸⁹⁰]+)$/;

const isUnit = (text: string): boolean => {
  const parts = text.split(/[\s·⋅*/.]+/).filter((part) => part !== "" && part !== "1");
  return (
    parts.length > 0 &&
    !(parts.length === 1 && AMBIGUOUS.test(text.trim())) &&
    parts.every((part) => {
      const bare = part.replace(POWER, "");
      return PREFIXED.test(bare) || WHOLE.test(bare);
    })
  );
};

/** "Stress (MPa)" and "Stress [MPa]" are in MPa; "Slope (adjusted)" is in nothing. */
export function unitOf(column: string): string | undefined {
  const [, round, square] = /(?:\(([^()]+)\)|\[([^[\]]+)\])\s*$/.exec(column) ?? [];
  const unit = (round ?? square ?? "").trim();
  return isUnit(unit) ? unit : undefined;
}

/** What a name with its unit says apart: "Stress (MPa)" is the stress, in MPa. */
export function unitApart(name: string): { readonly what?: string; readonly unit?: string } {
  const unit = unitOf(name);
  const what = (
    unit === undefined ? name : name.replace(/\s*(?:\([^()]*\)|\[[^[\]]*\])\s*$/, "")
  ).trim();
  return { ...(what && { what }), ...(unit !== undefined && { unit }) };
}

type Role =
  { readonly is: Spread | "n" | "test" } | { readonly is: "low" | "high"; readonly level?: string };

const plain = (column: string) =>
  column
    .replace(/(?:\([^()]*\))\s*$/, (unit) => (unitOf(unit) === undefined ? unit : ""))
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[_.\-()]+(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const LOW = "low|lower|lo|lwr|min ci|inferior|desde";
const HIGH = "high|upper|hi|upr|superior|hasta";
const INTERVAL = "ci|conf|confidence|interval|limit|bound|ic|límite|limite";
const LEVEL =
  /(\d{2}(?:\.\d+)?)\s*%?\s*(?:ci|ic|conf|cred|hdi)|(?:ci|ic|conf|cred|hdi)\s*(\d{2}(?:\.\d+)?)/;

/** What a column is for, by its name; `undefined` for a number of the study. */
function roleOf(column: string): Role | undefined {
  const raw = column.trim();
  // "[0.025" and "0.975]" of statsmodels, "2.5 %" and "97.5 %" of R.
  const quantile = /^\[?\s*(\d+(?:\.\d+)?)\s*(%?)\s*\]?$/.exec(raw);
  if (quantile !== null) {
    const at = Number(quantile[1]) * (quantile[2] === "%" ? 1 : 100);
    if (at <= 0 || at >= 100 || (quantile[2] === "" && Number(quantile[1]) >= 1)) return undefined;
    const level = `${Number(Math.abs(100 - 2 * at).toFixed(3))}`;
    return at < 50 ? { is: "low", level } : at > 50 ? { is: "high", level } : undefined;
  }
  const name = plain(raw);
  if (name === "±" || /^(?:err|error|uncertainty|unc|incertidumbre)$/.test(name))
    return { is: "±" };
  if (
    /(?:^|\s)(?:se|sem|s e|std err|std error|standard error|stderr|error estándar|ee)$/.test(name)
  )
    return { is: "se" };
  if (/(?:^|\s)(?:sd|std|stdev|std dev|standard deviation|desviación estándar|de)$/.test(name))
    return { is: "sd" };
  if (/^(?:n|nobs|n obs|no obs|count|sample size|observations|casos|muestra)$/.test(name))
    return { is: "n" };
  if (
    /^(?:t|z|f|p|df|gl|t value|z value|p value|pvalue|p>\|[tz]\||pr\(>\|[tz]\|\)?|statistic|chi2|χ²|r²|r2|r squared|aic|bic)$/.test(
      name,
    )
  )
    return { is: "test" };
  const [, first, second] = LEVEL.exec(name) ?? [];
  const level = first ?? second;
  const side = new RegExp(
    `(?:^|\\s)(?:(${LOW})|(${HIGH}))(?:\\s\\d+)?(?:\\s(?:${INTERVAL}|\\d+|%))*$`,
  ).exec(name);
  if (side === null) return undefined;
  return { is: side[1] === undefined ? "high" : "low", ...(level === undefined ? {} : { level }) };
}

/** The first words of a name that says whose spread it is: "b" of "b_se". */
const ownerNamed = (
  column: string,
  names: readonly string[],
  roles: readonly (Role | undefined)[],
) => {
  const name = plain(column);
  const found = names
    .map((one, at) => ({ at, one: plain(one) }))
    .filter(
      ({ at, one }) =>
        roles[at] === undefined &&
        one !== "" &&
        (name.startsWith(`${one} `) || name.endsWith(` ${one}`)),
    )
    .sort((a, b) => b.one.length - a.one.length);
  return found[0]?.at;
};

/**
 * What the table says beside a number. `records` has the names of the columns first; `row` counts under them. The numbers that say
 * how sure it is are written with its decimals, unless that would write a zero.
 */
export function besideOf(
  [header = [], ...rows]: readonly (readonly string[])[],
  row: number,
  column: number,
  decimals?: number,
): Beside {
  const cells = rows[row] ?? [];
  const names = header.map((name) => name.trim());
  const roles = names.map(roleOf);
  const number = (at: number) => {
    const cell = (cells[at] ?? "").trim();
    return isTableNumber(cell) ? cell : undefined;
  };
  const unit = unitOf(names[column] ?? "");
  const own = roles[column];
  if (own !== undefined) return unit === undefined ? {} : { unit };
  const isNumbers = (at: number) => rows.some((cell) => isTableNumber((cell[at] ?? "").trim()));
  const ownerOf = (at: number): number | undefined => {
    const named = ownerNamed(names[at] ?? "", names, roles);
    if (named !== undefined) return named;
    for (let before = at - 1; before >= 0; before--)
      if (roles[before] === undefined) return isNumbers(before) ? before : undefined;
    return undefined;
  };
  const mine = names.flatMap((_, at) =>
    ["±", "se", "sd", "low", "high"].includes(roles[at]?.is ?? "") && ownerOf(at) === column
      ? [at]
      : [],
  );
  const one = (is: Role["is"]) => {
    const found = mine.filter((at) => roles[at]?.is === is);
    return found.length === 1 ? found[0] : undefined;
  };
  const rounded = (cell: string) => {
    if (decimals === undefined || decimals >= decimalsOf(cell)) return cell;
    const short = withDecimals(cell, decimals);
    return Number(short.replace("−", "-")) === 0 ? cell : short;
  };
  const spread = (["se", "sd", "±"] as const).find((is) => one(is) !== undefined);
  const said = spread === undefined ? "" : (cells[one(spread) as number] ?? "").trim();
  const [lowAt, highAt] = [one("low"), one("high")];
  const low = lowAt === undefined ? undefined : number(lowAt);
  const high = highAt === undefined ? undefined : number(highAt);
  const toNumber = (cell: string) => Number(cell.replace("−", "-"));
  const value = toNumber((cells[column] ?? "").trim());
  // An interval that does not hold the number is of something else, or on another scale.
  const holds =
    low !== undefined && high !== undefined && toNumber(low) <= value && value <= toNumber(high);
  const levelOf = (at: number | undefined) => {
    const role = at === undefined ? undefined : roles[at];
    return role !== undefined && "level" in role ? role.level : undefined;
  };
  const level = levelOf(lowAt) === levelOf(highAt) ? levelOf(lowAt) : undefined;
  const counts = roles.flatMap((role, at) => (role?.is === "n" ? [at] : []));
  const n = counts.length === 1 ? number(counts[0] as number) : undefined;
  return {
    ...(unit === undefined ? {} : { unit }),
    ...(spread === undefined || said === "" || (spread !== "±" && !isTableNumber(said))
      ? {}
      : { spread, uncertainty: isTableNumber(said) ? rounded(said) : said }),
    ...(holds
      ? { low: rounded(low), high: rounded(high), ...(level === undefined ? {} : { level }) }
      : {}),
    ...(n !== undefined && /^\d+(?:\.0+)?$/.test(n) ? { n: n.replace(/\.0+$/, "") } : {}),
  };
}

const RAISED: Readonly<Record<string, string>> = {
  "⁻": "-",
  "⁺": "",
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
};

/** A unit as TeX writes it, with its powers raised. */
export const texUnit = (unit: string): string =>
  unit
    .trim()
    .replace(/[\\{}$]/g, "")
    .replace(
      /[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]+/g,
      (raised) => `^${[...raised].map((one) => RAISED[one] ?? "").join("")}`,
    )
    .replace(/[%&#_]/g, "\\$&")
    .replace(/\^([-−+]?\d+)/g, (_, power: string) => `$^{${power.replace("−", "-")}}$`)
    .replace(/\^(?!\{)/g, "")
    .replace(/℃/g, "°C")
    .replace(/°/g, "$^{\\circ}$")
    .replace(/[µμ]/g, "$\\mu$")
    .replace(/Ω/g, "$\\Omega$")
    .replace(/[·⋅]/g, "$\\cdot$")
    .replace(/ +/g, "~");

/** How a paper calls them, in the language it is written in. */
export const besideWords = (language: string | undefined) =>
  language?.slice(0, 2) === "es"
    ? {
        se: "EE",
        sd: "DE",
        interval: (level: string | undefined, percent: string) =>
          level === undefined ? "intervalo de" : `IC del ${level}${percent}`,
        to: "a",
      }
    : {
        se: "SE",
        sd: "SD",
        interval: (level: string | undefined, percent: string) =>
          level === undefined ? "interval" : `${level}${percent} CI`,
        to: "to",
      };
