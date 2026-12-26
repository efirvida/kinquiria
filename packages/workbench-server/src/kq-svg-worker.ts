/**
 * The child process that rasterizes one SVG (`kq-svg.ts`; ADR-0068 decision 5, M4c). It is a process of its own so the
 * parent can kill it at the time limit: libvips works on threads that a promise cannot cancel.
 *
 * In: the SVG on stdin; `argv`: pixels per inch, the most pixels, the longest side, and 1 for an
 * SVG of the application's own (`convertSvg`). Out, on stdout: one line of JSON
 * (`{ ok, ... }`) and, when `ok`, the PNG after the newline. Nothing is read from the network or from other files: the SVG
 * is loaded from a buffer, and librsvg then resolves no `href` outside the data it was given (observed in `kq-svg.test.ts`).
 */
import sharp from "sharp";

const [ppi = 300, maxPixels = 40_000_000, maxSide = 16383, ours = 0] = process.argv
  .slice(2)
  .map(Number);
const reply = (head: Record<string, unknown>, body?: Buffer) => {
  process.stdout.write(`${JSON.stringify(head)}\n`);
  if (body !== undefined) process.stdout.write(body);
};

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
const svg = Buffer.concat(chunks);

const large = { unlimited: ours === 1 };

try {
  sharp.cache(false);
  sharp.concurrency(1);
  // The header only: the size at 72 ppi, in the library's own reading of width, height, viewBox and units.
  const meta = await sharp(svg, { ...large, limitInputPixels: false }).metadata();
  const scale = ppi / 72;
  const wanted = { width: (meta.width ?? 0) * scale, height: (meta.height ?? 0) * scale };
  if (wanted.width < 1 || wanted.height < 1) {
    reply({ ok: false, kind: "convert", reason: "the SVG has no size" });
  } else {
    // libvips scales a document by its density twice when the size has a physical unit (`pt`, `in`, `mm`): the density
    // that gives the wanted pixels is `ppi` for a unitless size and `72 * sqrt(ppi / 72)` for one with a unit. The header
    // says which, without drawing anything; the two differ by a factor of `scale`, so a percent of rounding is no doubt.
    let found: { density: number; width: number; height: number } | undefined;
    for (const density of [ppi, 72 * Math.sqrt(scale)]) {
      const at = await sharp(svg, { ...large, density, limitInputPixels: false }).metadata();
      const [width, height] = [at.width ?? 0, at.height ?? 0];
      if (
        Math.abs(width - wanted.width) <= 2 + wanted.width / 100 &&
        Math.abs(height - wanted.height) <= 2 + wanted.height / 100
      ) {
        found = { density, width, height };
        break;
      }
    }
    if (found === undefined) {
      reply({ ok: false, kind: "convert", reason: "its size could not be read" });
    } else if (
      found.width * found.height > maxPixels ||
      found.width > maxSide ||
      found.height > maxSide
    ) {
      reply({ ok: false, kind: "size", width: found.width, height: found.height });
    } else {
      const drawn = sharp(svg, { ...large, density: found.density, limitInputPixels: maxPixels });
      const out = await (ours === 1 ? drawn.withMetadata({ density: ppi }) : drawn)
        .png()
        .toBuffer({ resolveWithObject: true });
      reply(
        {
          ok: true,
          width: out.info.width,
          height: out.info.height,
          sharp: sharp.versions.sharp,
          librsvg: sharp.versions.rsvg,
          libvips: sharp.versions.vips,
        },
        out.data,
      );
    }
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  reply({ ok: false, kind: "convert", reason: message.split("\n")[0]?.slice(0, 200) ?? "" });
}
