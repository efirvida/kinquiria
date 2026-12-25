/** PDFs with the notes of a reader on them, written by hand for the tests. */
export interface TestNote {
  /** The words that are marked, as they are in one line of the page. */
  readonly on?: string;
  /** Or a point of the page, from its bottom left. */
  readonly point?: readonly [number, number];
  readonly subtype?: string;
  readonly text?: string;
  readonly author?: string;
  readonly at?: string | undefined;
  /** The note of the same page this one answers, or is a part of. */
  readonly answers?: number;
  readonly group?: number;
}
export interface TestPage {
  readonly lines: readonly (readonly [x: number, y: number, text: string])[];
  readonly notes: readonly TestNote[];
}

/** Every letter is as wide as this in Courier. */
const LETTER = 0.6;
const SIZE = 11;
const string = (text: string) => `(${text.replace(/[()]/g, "\\$&")})`;

export function annotatedPdf(pages: readonly TestPage[]): Buffer {
  const objects: string[] = [];
  const add = (object: string) => objects.push(object);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>");
  const kids = pages.map(({ lines, notes }) => {
    const content = lines
      .map(([x, y, text]) => `BT /F1 ${SIZE} Tf ${x} ${y} Td ${string(text)} Tj ET`)
      .join("\n");
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const first = objects.length + 1;
    for (const { on, point, text, author, at, answers, group, ...note } of notes) {
      const { subtype = on === undefined ? "Text" : "Highlight" } = note;
      let [x0, y0] = point ?? [0, 0];
      let x1 = x0 + 18;
      if (on !== undefined) {
        const line = lines.find((one) => one[2].includes(on));
        if (line === undefined) throw new Error(`no line has "${on}"`);
        x0 = line[0] + line[2].indexOf(on) * LETTER * SIZE;
        x1 = x0 + on.length * LETTER * SIZE;
        y0 = line[1] - 2;
      }
      const y1 = y0 + SIZE;
      const parent = answers ?? group;
      add(
        `<< /Type /Annot /Subtype /${subtype} /Rect [${x0} ${y0} ${x1} ${y1}]${
          on === undefined ? "" : ` /QuadPoints [${x0} ${y1} ${x1} ${y1} ${x0} ${y0} ${x1} ${y0}]`
        }${text === undefined ? "" : ` /Contents ${string(text)}`}${
          author === undefined ? "" : ` /T ${string(author)}`
        }${at === undefined ? "" : ` /M ${string(at)} /CreationDate ${string(at)}`}${
          parent === undefined
            ? ""
            : ` /IRT ${first + parent} 0 R /RT /${group === undefined ? "R" : "Group"}`
        } >>`,
      );
    }
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${stream} 0 R /Annots [${notes.map((_, i) => `${first + i} 0 R`).join(" ")}] >>`,
    );
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map((n) => `${n} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets = objects.map((object, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
