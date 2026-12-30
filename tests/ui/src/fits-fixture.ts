/** The file of files-media.html#fits, smaller: a field of stars with its place in the sky, and a table of three of them. */
const block = (bytes: Buffer, fill: number): Buffer =>
  Buffer.concat([bytes, Buffer.alloc((2880 - (bytes.length % 2880)) % 2880, fill)]);
const header = (cards: readonly (readonly [string, string | number | boolean])[]): Buffer => {
  const lines = cards.map(([key, value]) => {
    const said = typeof value === "string" ? `'${value.replaceAll("'", "''").padEnd(8)}'` : typeof value === "boolean" ? (value ? "T" : "F").padStart(20) : String(value).padStart(20);
    return `${key.padEnd(8)}= ${said}`.padEnd(80);
  });
  return block(Buffer.from([...lines, "END".padEnd(80)].join(""), "latin1"), 32);
};

export const SIDE = { width: 1536, height: 1117 };
/** The brightest star, from 1, and what is there. */
export const STAR = { x: 769, y: 560, value: 5000 };

export function field(): Buffer {
  const { width, height } = SIDE;
  const values = new Float32Array(width * height);
  let seed = 7;
  const any = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < values.length; n++) values[n] = 100 + 8 * (any() + any() - 1);
  const star = (at: number, up: number, light: number, wide: number) => {
    const far = Math.ceil(wide * 4);
    for (let y = Math.max(0, Math.floor(up) - far); y < Math.min(height, up + far); y++)
      for (let x = Math.max(0, Math.floor(at) - far); x < Math.min(width, at + far); x++)
        values[y * width + x]! += light * Math.exp(-((x - at) ** 2 + (y - up) ** 2) / (2 * wide ** 2));
  };
  for (let n = 0; n < 160; n++) star(any() * width, any() * height, 60 + any() ** 4 * 3000, 2 + any() * 4);
  star(STAR.x - 1, STAR.y - 1, 4000, 12);
  // Its middle is flat, as a star that filled the detector: the pointer is over it wherever a point of the screen falls.
  for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) values[(STAR.y - 1 + y) * width + STAR.x - 1 + x] = STAR.value;
  const picture = Buffer.from(values.buffer).swap32();
  const rows = [10.68471, 10.70112, 10.66034].map((place, n) => {
    const row = Buffer.alloc(28);
    row.writeBigInt64BE(1152921504606846976n + BigInt(n), 0);
    row.writeDoubleBE(place, 8);
    row.writeFloatBE([0.4182, 0.0931, 0.772][n]!, 16);
    row.write(`star ${n}`, 20, "latin1");
    return row;
  });
  return Buffer.concat([
    header([
      ["SIMPLE", true], ["BITPIX", -32], ["NAXIS", 2], ["NAXIS1", width], ["NAXIS2", height], ["EXTEND", true],
      ["OBJECT", "M 31 field"], ["TELESCOP", "1.2 m Schmidt"], ["EXPTIME", 30.5],
      ["CTYPE1", "RA---TAN"], ["CTYPE2", "DEC--TAN"], ["CRPIX1", STAR.x], ["CRPIX2", STAR.y], ["CRVAL1", 10.68471], ["CRVAL2", 41.26875],
      ["CDELT1", -0.0001], ["CDELT2", 0.0001],
    ]),
    block(picture, 0),
    header([
      ["XTENSION", "BINTABLE"], ["BITPIX", 8], ["NAXIS", 2], ["NAXIS1", 28], ["NAXIS2", 3], ["PCOUNT", 0], ["GCOUNT", 1], ["TFIELDS", 4], ["EXTNAME", "STARS"],
      ["TTYPE1", "ID"], ["TFORM1", "K"], ["TTYPE2", "RA"], ["TFORM2", "D"], ["TUNIT2", "deg"], ["TTYPE3", "FLUX"], ["TFORM3", "E"], ["TUNIT3", "Jy"], ["TTYPE4", "NAME"], ["TFORM4", "8A"],
      ["EXPTIME", 30.5],
    ]),
    block(Buffer.concat(rows), 0),
  ]);
}
