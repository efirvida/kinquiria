import { createHash } from "node:crypto";

const namedColours = new Set((
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
).split(" "));

export const fixturePath = (url: string) => createHash("sha256").update(url).digest("hex");
export const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export function references(source: string): string[] {
  return [...source.matchAll(/\b(?:href|src|xlink:href)\s*=\s*["']([^"']+)["']|url\(\s*["']?([^\s)'"]+)["']?\s*\)/g)]
    .map((match) => match[1] ?? match[2]!);
}

export function checkCss(source: string, defined: Set<string>): string[] {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const local = new Set([...defined, ...[...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!)]);
  const findings = [...css.matchAll(/var\(\s*(--[\w-]+)/g)]
    .filter((m) => !local.has(m[1]!)).map((m) => `undefined token: ${m[1]}`);
  // Examine declaration values, never selectors, comments, or custom-property definitions.
  for (const match of css.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:\s*([^;{}]+)/g)) {
    if (match[1]!.startsWith("--")) continue;
    const value = match[2]!.replace(/var\(\s*--[\w-]+|url\([^)]*\)|["'][^"']*["']/g, "");
    for (const colour of value.matchAll(/#[\da-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|\b[a-z]+\b/gi)) {
      if (colour[0].startsWith("#") || colour[0].endsWith("(") || namedColours.has(colour[0].toLowerCase())) findings.push(`hard-coded colour: ${colour[0]}`);
    }
  }
  return findings;
}

/**
 * Volatile text a screen shows from the machine it runs on: the random temp directory of the test project
 * and the port of a local address. A baseline holds the placeholder, never the literal value.
 */
export const volatileText: ReadonlyArray<readonly [pattern: RegExp, placeholder: string]> = [
  [/\/[^\s"']*?wb-library-[\w-]+/g, "<project-dir>"],
  [/\b(?:127\.0\.0\.1|localhost):\d{2,5}\b/g, "<local-address>"],
];

export function maskVolatile(text: string): string {
  return volatileText.reduce((out, [pattern, placeholder]) => out.replace(pattern, placeholder), text);
}
