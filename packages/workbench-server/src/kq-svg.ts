/**
 * Converting a kept SVG for LaTeX (ADR-0068 decision 5, open question 5; M4c).
 *
 * No vector route exists in the workspace: `sharp` (libvips with librsvg) reads SVG but writes no PDF, and no package
 * that writes a PDF from an SVG is installed. The route is therefore a PNG.
 *
 * - **Resolution:** 300 pixels per inch (`SVG_SETTINGS.ppi`), the usual print figure.
 * - **Size:** the library reads the SVG's own size: `width` and `height` with their units (`pt`, `in`, `mm`, `cm`, `pc`); a
 *   unitless number or `px` is a point (1/72 in), which is what matplotlib writes (`pt`); without them the `viewBox`;
 *   without that, the extent of the drawing. A figure of 100 pt by 50 pt is 417 by 208 pixels. An SVG with none of these
 *   gives no size and is refused.
 * - **Bounds:** at most 40 million pixels and 16383 on a side (libvips' own largest image); beyond that the figure is
 *   refused with the numbers. At most 30 seconds, and the child process is killed at the limit.
 * - **Safety:** the SVG is rendered in a child process from a buffer. It gets no file to resolve relative references
 *   against, and the observed behaviour (tests) is that external `href`s, `@import` and external entities fetch and read
 *   nothing.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SVG_SETTINGS = {
  format: "png",
  ppi: 300,
  maxPixels: 40_000_000,
  maxSide: 16383,
} as const;
export const SVG_TIMEOUT_MS = 30_000;
const MAX_OUTPUT = 128 * 1024 * 1024;
const WORKER = fileURLToPath(new URL("./kq-svg-worker.js", import.meta.url));

export interface SvgConversion {
  readonly ok: true;
  readonly png: Buffer;
  readonly width: number;
  readonly height: number;
  readonly library: "sharp";
  readonly version: string;
  readonly librsvg: string;
  readonly libvips: string;
}

export async function convertSvg(
  svg: Buffer,
  options: {
    readonly timeoutMs?: number;
    readonly ppi?: number;
    readonly maxPixels?: number;
    /** The SVG was made here, with pictures in it: it may be larger than a drawing is, and the PNG says its resolution. */
    readonly ours?: true;
  } = {},
): Promise<SvgConversion | { readonly ok: false; readonly reason: string }> {
  const { ppi, maxPixels } = { ...SVG_SETTINGS, ...options };
  const timeoutMs = options.timeoutMs ?? SVG_TIMEOUT_MS;
  const child = spawn(
    process.execPath,
    [
      WORKER,
      String(ppi),
      String(maxPixels),
      String(SVG_SETTINGS.maxSide),
      options.ours === true ? "1" : "0",
    ],
    {
      // Nothing of the application's environment goes in; `ELECTRON_RUN_AS_NODE` makes an Electron binary behave as Node.
      env: {
        ELECTRON_RUN_AS_NODE: "1",
        ...(process.env.HOME === undefined ? {} : { HOME: process.env.HOME }),
        ...(process.env.TMPDIR === undefined ? {} : { TMPDIR: process.env.TMPDIR }),
      },
      stdio: ["pipe", "pipe", "ignore"],
    },
  );
  const out: Buffer[] = [];
  let size = 0;
  let overflow = false;
  let timedOut = false;
  child.stdout.on("data", (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_OUTPUT) {
      overflow = true;
      child.kill("SIGKILL");
    } else out.push(chunk);
  });
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, timeoutMs);
  const code = await new Promise<number | null>((resolve) => {
    child.on("error", () => resolve(null));
    child.on("close", (status) => resolve(status));
    child.stdin.on("error", () => undefined);
    child.stdin.end(svg);
  });
  clearTimeout(timer);

  const seconds = timeoutMs >= 1000 ? `${Math.round(timeoutMs / 1000)} seconds` : `${timeoutMs} ms`;
  if (timedOut)
    return { ok: false, reason: `the SVG could not be converted: it took longer than ${seconds}` };
  if (overflow)
    return { ok: false, reason: "the SVG could not be converted: the picture is too large" };
  const all = Buffer.concat(out);
  const newline = all.indexOf(0x0a);
  if (code !== 0 || newline < 0)
    return { ok: false, reason: "the SVG could not be converted: the converter stopped" };
  let head: Record<string, unknown>;
  try {
    head = JSON.parse(all.subarray(0, newline).toString("utf8")) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: "the SVG could not be converted: the converter stopped" };
  }
  if (head.ok !== true) {
    if (head.kind === "size") {
      const width = Number(head.width);
      const height = Number(head.height);
      const million = (width * height) / 1_000_000;
      const shown = million >= 10 ? Math.round(million) : Math.round(million * 10) / 10;
      return {
        ok: false,
        reason: `the SVG is too large to convert: it would be ${width}x${height} pixels, ${shown} million pixels at ${ppi} ppi; the limit is ${maxPixels / 1_000_000} million pixels and ${SVG_SETTINGS.maxSide} on a side`,
      };
    }
    return { ok: false, reason: `the SVG could not be converted: ${String(head.reason ?? "")}` };
  }
  return {
    ok: true,
    png: all.subarray(newline + 1),
    width: Number(head.width),
    height: Number(head.height),
    library: "sharp",
    version: String(head.sharp),
    librsvg: String(head.librsvg),
    libvips: String(head.libvips),
  };
}
