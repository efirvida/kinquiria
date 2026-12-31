/**
 * The child process that rasterizes one SVG (`kq-svg.ts`; ADR-0068 decision 5, M4c). It is a process of its own so the
 * parent can kill it at the time limit.
 *
 * In: the SVG on stdin; `argv`: pixels per inch, the most pixels, the longest side, and 1 for an
 * SVG of the application's own (`convertSvg`). Out, on stdout: one line of JSON
 * (`{ ok, ... }`) and, when `ok`, the PNG after the newline. Nothing is read from the network or from other files (`alone`).
 *
 * The engine is resvg and not the librsvg of `sharp`: that one brings its own glib, Electron on Linux has loaded the one of the
 * computer, and the two together end the process at the first SVG.
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { crc32 } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";

const [ppi = 300, maxPixels = 40_000_000, maxSide = 16383, ours = 0] = process.argv
  .slice(2)
  .map(Number);
const reply = (head: Record<string, unknown>, body?: Buffer) => {
  process.stdout.write(`${JSON.stringify(head)}\n`);
  if (body !== undefined) process.stdout.write(body);
};

/**
 * The SVG with nothing in it that names another file: resvg opens a picture by its path. An address stays when it is a place of
 * the SVG or holds the picture itself. An entity that writes marks could hide one, so it is refused; the names of spaces that
 * Illustrator writes as entities are plain text, and stay.
 */
function alone(svg: string): string {
  for (const [, value = ""] of svg.matchAll(/<!ENTITY\s+[^\s>]+\s+("[^"]*"|'[^']*')/g))
    if (/<|&#/.test(value)) throw new Error("it has an entity with marks in it");
  return svg.replace(
    /([\w:.-]*href)(\s*=\s*)("[^"]*"|'[^']*')/gi,
    (all, name, is, value: string) => (/^["']\s*(#|data:)/i.test(value) ? all : `${name}${is}""`),
  );
}

/** The families the computer uses for the general names. Windows and macOS have the ones that resvg takes by itself. */
function families() {
  if (process.platform !== "linux") return {};
  const [sans, serif, mono] = ["sans-serif", "serif", "monospace"].map((name) => {
    try {
      const said = execFileSync("fc-match", ["-f", "%{family[0]}", name], {
        encoding: "utf8",
        timeout: 5000,
        stdio: ["ignore", "pipe", "ignore"],
      });
      return said.trim() || undefined;
    } catch {
      return undefined;
    }
  });
  return {
    ...(sans && { defaultFontFamily: sans, sansSerifFamily: sans }),
    ...(serif && { serifFamily: serif }),
    ...(mono && { monospaceFamily: mono }),
  };
}

/** The PNG with its resolution said (`pHYs`, in pixels per metre), right after its header. */
function withResolution(png: Buffer): Buffer {
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9, 0);
  chunk.write("pHYs", 4, "latin1");
  chunk.writeUInt32BE(Math.round(ppi / 0.0254), 8);
  chunk.writeUInt32BE(Math.round(ppi / 0.0254), 12);
  chunk.writeUInt8(1, 16);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 17)), 17);
  const header = 8 + 25;
  return Buffer.concat([png.subarray(0, header), chunk, png.subarray(header)]);
}

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

try {
  const scale = ppi / 72;
  // At 72 per inch a point is a pixel, and so is a number with no unit.
  const drawing = new Resvg(alone(Buffer.concat(chunks).toString("utf8")), {
    dpi: 72,
    fitTo: { mode: "zoom", value: scale },
    font: { loadSystemFonts: true, ...families() },
  });
  const width = Math.round(drawing.width * scale);
  const height = Math.round(drawing.height * scale);
  if (width < 1 || height < 1) {
    reply({ ok: false, kind: "convert", reason: "the SVG has no size" });
  } else if (width * height > maxPixels || width > maxSide || height > maxSide) {
    reply({ ok: false, kind: "size", width, height });
  } else {
    const made = drawing.render();
    const png = made.asPng();
    const { version } = createRequire(import.meta.url)("@resvg/resvg-js/package.json") as {
      version: string;
    };
    reply(
      { ok: true, width: made.width, height: made.height, version },
      ours === 1 ? withResolution(png) : png,
    );
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  reply({ ok: false, kind: "convert", reason: message.split("\n")[0]?.slice(0, 200) ?? "" });
}
