/**
 * PDFs set as many papers were until about 2015, written by hand for the tests: the words in Helvetica, and the signs in a font
 * of their own whose glyphs have the names of other characters. It draws a minus and calls it "two", a plus-minus "six" and a
 * less-than "comma".
 */
type Contour = readonly (readonly [number, number])[];

const bar = (low: number): Contour => [
  [120, low],
  [120, low + 46],
  [710, low + 46],
  [710, low],
];
const cross: Contour = [
  [390, 230],
  [390, 400],
  [120, 400],
  [120, 440],
  [390, 440],
  [390, 610],
  [430, 610],
  [430, 440],
  [710, 440],
  [710, 400],
  [430, 400],
  [430, 230],
];
const less: Contour = [
  [748, 36],
  [84, 302],
  [84, 344],
  [748, 610],
  [748, 563],
  [144, 323],
  [748, 82],
];
/** What each sign is called in the font, and what it draws. */
const SIGNS: Readonly<Record<string, readonly [name: string, contours: readonly Contour[]]>> = {
  "<": [",", [less]],
  "−": ["2", [bar(300)]],
  "±": ["6", [bar(28), cross]],
};

const u16 = (...values: readonly number[]) => {
  const out = Buffer.alloc(values.length * 2);
  values.forEach((value, i) => {
    out.writeUInt16BE(value & 0xffff, i * 2);
  });
  return out;
};
const u32 = (value: number) => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0);
  return out;
};
const padded = (table: Buffer) => Buffer.concat([table, Buffer.alloc(-table.length & 3)]);

function glyph(contours: readonly Contour[]): Buffer {
  const points = contours.flat();
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const ends: number[] = [];
  for (const contour of contours) ends.push((ends.at(-1) ?? -1) + contour.length);
  const steps = (values: readonly number[]) =>
    values.map((value, i) => value - (values[i - 1] ?? 0));
  return padded(
    Buffer.concat([
      u16(contours.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)),
      u16(...ends, 0),
      Buffer.alloc(points.length, 1),
      u16(...steps(xs)),
      u16(...steps(ys)),
    ]),
  );
}

/** A TrueType font with these signs, each under the character it is called by. */
function signFont(): Buffer {
  const signs = Object.values(SIGNS);
  const glyphs = [Buffer.alloc(0), ...signs.map(([, contours]) => glyph(contours))];
  const starts = [0];
  for (const one of glyphs) starts.push((starts.at(-1) as number) + one.length);
  const codes = signs.map(([name]) => name.charCodeAt(0));
  const segments = codes.length + 1;
  const map = [
    ...[4, 16 + segments * 8, 0, segments * 2, 4, 1, segments * 2 - 4],
    ...codes,
    0xffff,
    0,
    ...codes,
    0xffff,
    ...codes.map((code, i) => i + 1 - code),
    1,
    ...Array<number>(segments).fill(0),
  ];
  const tables: Readonly<Record<string, Buffer>> = {
    cmap: Buffer.concat([u16(0, 1, 3, 1), u32(12), u16(...map)]),
    glyf: Buffer.concat(glyphs),
    head: Buffer.concat([
      u32(0x10000),
      u32(0x10000),
      u32(0),
      u32(0x5f0f3cf5),
      u16(3, 1000),
      Buffer.alloc(16),
      u16(0, 0, 800, 700, 0, 8, 2, 1, 0),
    ]),
    hhea: Buffer.concat([
      u32(0x10000),
      u16(800, -200, 0, 833, 0, 0, 800, 1, 0, 0, 0, 0, 0, 0, 0, glyphs.length),
    ]),
    hmtx: u16(...glyphs.flatMap(() => [833, 84])),
    loca: Buffer.concat(starts.map(u32)),
    maxp: Buffer.concat([u32(0x10000), u16(glyphs.length, 16, 2, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)]),
  };
  const names = Object.keys(tables);
  let at = 12 + names.length * 16;
  const head: Buffer[] = [u32(0x10000), u16(names.length, 64, 2, names.length * 16 - 64)];
  for (const name of names) {
    const table = tables[name] as Buffer;
    head.push(Buffer.from(name, "latin1"), u32(0), u32(at), u32(table.length));
    at += padded(table).length;
  }
  return Buffer.concat([...head, ...names.map((name) => padded(tables[name] as Buffer))]);
}

const escaped = (words: string) => words.replace(/[\\()]/g, "\\$&");

/** Pages of these lines, as a person reads them: a "−", a "±" or a "<" is drawn with the font of signs. */
export function pdfWithSigns(pages: readonly (readonly string[])[], size = 12): Buffer {
  const font = signFont();
  const objects: Buffer[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${7 + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Type /Font /Subtype /TrueType /BaseFont /AAAAAA+Signs /FirstChar 32 /LastChar 54 /Widths [${Array<number>(23).fill(833).join(" ")}] /Encoding /WinAnsiEncoding /FontDescriptor 5 0 R >>`,
    "<< /Type /FontDescriptor /FontName /AAAAAA+Signs /Flags 32 /FontBBox [0 0 800 700] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 46 /FontFile2 6 0 R >>",
    Buffer.concat([
      Buffer.from(`<< /Length ${font.length} /Length1 ${font.length} >>\nstream\n`),
      font,
      Buffer.from("\nendstream"),
    ]),
    ...pages.flatMap((lines, i) => {
      const content = `BT 72 720 Td 18 TL\n${lines
        .map((line) =>
          line
            .split(/([−±<])/u)
            .filter((part) => part !== "")
            .map((part) => {
              const sign = SIGNS[part];
              return sign === undefined
                ? `/F1 ${size} Tf (${escaped(part)}) Tj`
                : `/F2 ${size} Tf (${sign[0]}) Tj`;
            })
            .join(" "),
        )
        .join(" T*\n")} ET`;
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${8 + i * 2} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ].map((object) => (typeof object === "string" ? Buffer.from(object, "latin1") : object));
  const out: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  let at = 9;
  const offsets = objects.map((object, i) => {
    const before = at;
    const whole = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      object,
      Buffer.from("\nendobj\n"),
    ]);
    out.push(whole);
    at += whole.length;
    return before;
  });
  out.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(out);
}
