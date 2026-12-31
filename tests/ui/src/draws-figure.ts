import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Page } from "@playwright/test";

type Shown = { kind: string; width: number; height: number; url: string };
/** A JPEG of 16 by 8 dots whose EXIF says it is seen turned a quarter (orientation 6). */
const TURNED_JPEG =
  "/9j/4QDIRXhpZgAASUkqAAgAAAAHABIBAwABAAAABgAAABoBBQABAAAAYgAAABsBBQABAAAAagAAACgBAwABAAAAAgAAADEBAgACAAAAeAAAABMCAwABAAAAAQAAAGmHBAABAAAAcgAAAAAAAAA4YwAA6AMAADhjAADoAwAABgAAkAcABAAAADAyMTABkQcABAAAAAECAwAAoAcABAAAADAxMDABoAMAAQAAAP//AAACoAQAAQAAABAAAAADoAQAAQAAAAgAAAAAAAAA/9sAQwANCQoLCggNCwoLDg4NDxMgFRMSEhMnHB4XIC4pMTAuKS0sMzpKPjM2RjcsLUBXQUZMTlJTUjI+WmFaUGBKUVJP/9sAQwEODg4TERMmFRUmTzUtNU9PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09P/8AAEQgACAAQAwEiAAIRAQMRAf/EABUAAQEAAAAAAAAAAAAAAAAAAAAF/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/EABUBAQEAAAAAAAAAAAAAAAAAAAUG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AkAAlc//Z";

/** A PNG of one colour with transparency (RGBA), written by hand: this package has no library of pictures. */
function pngOf(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const line = Buffer.alloc(1 + width * 4);
  for (let x = 0; x < width; x++) line.set([0x33, 0x66, 0x99, 0xcc], 1 + x * 4);
  const lines = Buffer.concat(Array.from({ length: height }, () => line));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(lines)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

type Workbench = { request(method: string, params: object): Promise<Record<string, string>> };

/**
 * The real application makes the PNG of a drawing. It is asked of Electron itself: a library of pictures that works in Node can end
 * its process there, because the two bring the same system libraries.
 */
export async function drawsFigure(page: Page, projectDir: string): Promise<void> {
  await mkdir(join(projectDir, "figures"), { recursive: true });
  await writeFile(
    join(projectDir, "figures/curve.svg"),
    `<svg xmlns="http://www.w3.org/2000/svg" width="100pt" height="50pt"><rect width="60" height="20" fill="#06c"/><text x="4" y="40" font-size="12">Cycles</text></svg>`,
  );
  const ask = (method: string, params: object) =>
    page.evaluate(([name, given]) => (window as unknown as { workbench: Workbench }).workbench.request(name as string, given as object), [method, params] as const);
  const { path } = await ask("figures.create", { name: "life", pictures: ["figures/curve.svg"] });
  const { png } = await ask("figures.make", { path: path as string });
  const bytes = await readFile(join(projectDir, png as string));
  expect(bytes.subarray(1, 4).toString("latin1")).toBe("PNG");
  expect(bytes.readUInt32BE(16), "its width in pixels").toBeGreaterThan(300);

  // Pictures of dots: one as it is, one that is shown smaller, and a photograph that the camera turned. A library that read
  // them ended the process of Electron on Linux at the first question about a PNG.
  await writeFile(join(projectDir, "figures/dots.png"), pngOf(832, 520));
  await writeFile(join(projectDir, "figures/large.png"), pngOf(2400, 300));
  await writeFile(join(projectDir, "figures/turned.jpg"), Buffer.from(TURNED_JPEG, "base64"));
  const sizeOf = async (name: string) => {
    const panel = (await ask("figures.panel", { path: `figures/${name}` })) as unknown as Shown;
    return [panel.kind, panel.width, panel.height, panel.url.slice(0, panel.url.indexOf(";"))];
  };
  expect(await sizeOf("dots.png")).toEqual(["raster", 832, 520, "data:image/png"]);
  expect(await sizeOf("large.png")).toEqual(["raster", 2400, 300, "data:image/png"]);
  expect(await sizeOf("turned.jpg")).toEqual(["raster", 8, 16, "data:image/png"]);
  const large = (await ask("figures.panel", { path: "figures/large.png" })) as unknown as Shown;
  expect(Buffer.from(large.url.split(",")[1] ?? "", "base64").readUInt32BE(16), "shown smaller").toBe(1600);
  const photos = await ask("figures.create", { name: "photos", pictures: ["figures/dots.png", "figures/turned.jpg"] });
  const written = await ask("figures.make", { path: photos.path as string });
  expect((await readFile(join(projectDir, written.png as string))).subarray(1, 4).toString("latin1")).toBe("PNG");
}
