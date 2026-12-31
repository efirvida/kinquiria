/**
 * A kept SVG figure is converted to PNG when it is copied for the build (ADR-0068 decision 5, open question 5; M4c).
 * The SVG is active content: these tests give it every way out the format has and check that nothing leaves the string.
 */

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import type { Reference } from "@kinquiria/core";
import { layoutPath } from "@kinquiria/core";
import { contentHash } from "@kinquiria/core/content-hash";
import { figureResolvers } from "./kq-figures.js";
import type { GeneratedFile, Resolution } from "./kq-preprocess.js";

interface SidecarJson {
  hash: string;
  sourceHash: string;
  source: string;
  conversion: {
    from: { file: string; hash: string };
    to: string;
    ppi: number;
    library: string;
    version: string;
  };
}
const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const NS = `xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"`;
const svgOf = (attrs: string, inner = `<rect width="10" height="10" fill="#c00"/>`, head = "") =>
  `${head}<svg ${NS} ${attrs}>${inner}</svg>`;

function project(svg: string | Buffer) {
  const root = mkdtempSync(join(tmpdir(), "kq-svg-"));
  roots.push(root);
  const projectDir = join(root, "p");
  const folder = join(projectDir, "manuscript");
  mkdirSync(layoutPath(projectDir, "keptOutputs"), { recursive: true });
  mkdirSync(folder, { recursive: true });
  const bytes = Buffer.from(svg);
  writeFileSync(layoutPath(projectDir, "keptOutputs", "plot.svg"), bytes);
  const reference = {
    id: "R-1a2b3c4d",
    type: "figure",
    title: "A plot",
    anchor: { artifact: ".kinquiria/kept-outputs/files/plot.svg", hash: contentHash(bytes) },
  } as unknown as Reference & { type: "figure" };
  const run = (options?: { svgTimeoutMs?: number }) =>
    figureResolvers(projectDir, folder, options).figure?.(
      reference,
      "R-1a2b3c4d",
    ) as Promise<Resolution>;
  const write = (files: readonly GeneratedFile[]) => {
    for (const file of files) {
      mkdirSync(dirname(join(folder, file.path)), { recursive: true });
      writeFileSync(join(folder, file.path), file.bytes);
    }
  };
  return { projectDir, folder, bytes, reference, run, write };
}

const pngSize = (bytes: Buffer | string) => {
  const b = Buffer.from(bytes);
  assert.equal(b.subarray(1, 4).toString(), "PNG", "a PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const ok = (r: Resolution) => {
  assert.ok(r.ok, "reason" in r ? r.reason : "");
  return r;
};
const pngOf = (r: Resolution) => {
  const file = ok(r).files?.find((f) => f.path.endsWith(".png"));
  assert.ok(file, "a .png file");
  return file.bytes as Buffer;
};
const sidecarOf = (r: Resolution) => {
  const file = ok(r).files?.find((f) => f.path.endsWith(".kq.json"));
  assert.ok(file);
  return JSON.parse(String(file.bytes)) as SidecarJson;
};

test("an SVG in points is a PNG at 300 ppi, and the sidecar says how it was made", async () => {
  const p = project(svgOf(`width="100pt" height="50pt"`));
  const r = await p.run();
  assert.deepEqual(pngSize(pngOf(r)), [417, 208]);
  const side = sidecarOf(r);
  assert.equal(side.hash, contentHash(pngOf(r)));
  assert.equal(side.sourceHash, p.reference.anchor.hash);
  assert.equal(side.source, ".kinquiria/kept-outputs/files/plot.svg");
  assert.equal(side.conversion.from.file, ".kinquiria/kept-outputs/files/plot.svg");
  assert.equal(side.conversion.from.hash, p.reference.anchor.hash);
  assert.equal(side.conversion.to, "png");
  assert.equal(side.conversion.ppi, 300);
  assert.equal(side.conversion.library, "resvg");
  assert.match(side.conversion.version, /^\d+\.\d+\.\d+$/);
  assert.match((r as { body: string }).body, /kq-generated\/figures\/R-1a2b3c4d\.png/);
  assert.deepEqual(
    ok(r).files?.map((f) => f.path),
    ["kq-generated/figures/R-1a2b3c4d.png", "kq-generated/figures/R-1a2b3c4d.png.kq.json"],
  );
});

test("the size comes from width and height, else from the viewBox, else from the drawing", async () => {
  assert.deepEqual(
    pngSize(pngOf(await project(svgOf(`width="2in" height="1in"`)).run())),
    [600, 300],
  );
  assert.deepEqual(
    pngSize(pngOf(await project(svgOf(`width="25.4mm" height="25.4mm"`)).run())),
    [300, 300],
  );
  assert.deepEqual(pngSize(pngOf(await project(svgOf(`viewBox="0 0 72 36"`)).run())), [300, 150]);
  assert.deepEqual(pngSize(pngOf(await project(svgOf(``)).run())), [42, 42]);
});

test("a drifted SVG is not converted: the mark, nothing copied", async () => {
  const p = project(svgOf(`width="10pt" height="10pt"`));
  writeFileSync(
    layoutPath(p.projectDir, "keptOutputs", "plot.svg"),
    svgOf(`width="20pt" height="20pt"`),
  );
  const r = await p.run();
  assert.deepEqual(r, { ok: false, reason: "changed since kept" });
});

test("a copy already made from the same bytes and settings is reused, not converted again", async () => {
  const p = project(svgOf(`width="100pt" height="50pt"`));
  const first = await p.run();
  const png = pngOf(first);
  // Put in the copy's place another PNG, with a sidecar that is consistent with it: a rerun that converts would undo it.
  const other = Buffer.from(png);
  other[other.length - 20] = (other[other.length - 20] ?? 0) ^ 1;
  const side = sidecarOf(first);
  side.hash = contentHash(other);
  p.write([
    { path: "kq-generated/figures/R-1a2b3c4d.png", bytes: other },
    {
      path: "kq-generated/figures/R-1a2b3c4d.png.kq.json",
      bytes: `${JSON.stringify(side, null, 2)}\n`,
    },
  ]);
  const again = await p.run();
  assert.ok(pngOf(again).equals(other), "the held copy is kept");
  assert.equal(sidecarOf(again).hash, contentHash(other));
  // Other settings recorded: converted again.
  side.conversion.ppi = 150;
  p.write([
    {
      path: "kq-generated/figures/R-1a2b3c4d.png.kq.json",
      bytes: `${JSON.stringify(side, null, 2)}\n`,
    },
  ]);
  const redone = await p.run();
  assert.ok(pngOf(redone).equals(png), "converted again");
  assert.equal(sidecarOf(redone).conversion.ppi, 300);
});

test("an SVG that would be too many pixels is refused with the reason and the numbers", async () => {
  const huge = await project(svgOf(`width="1000000" height="1000000"`)).run();
  assert.equal(huge.ok, false);
  assert.match((huge as { reason: string }).reason, /pixels at 300 ppi.*40 million/);
  const wide = await project(svgOf(`width="100in" height="100in"`)).run();
  assert.equal(wide.ok, false);
  assert.match((wide as { reason: string }).reason, /900 million pixels at 300 ppi/);
  assert.equal((await project(svgOf(`width="100in" height="50in"`)).run()).ok, false);
  // A page-sized figure is fine.
  assert.ok((await project(svgOf(`width="11.7in" height="8.3in"`)).run()).ok);
});

test("a document that is not an SVG, and an SVG with a doctype entity that is not defined, are refused with a reason", async () => {
  const text = await project("this is not svg").run();
  assert.equal(text.ok, false);
  assert.match((text as { reason: string }).reason, /could not be converted/);
  const xxe = await project(
    svgOf(
      `width="40" height="20"`,
      `<text x="0" y="15">&xxe;</text>`,
      `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/hostname">]>`,
    ),
  ).run();
  assert.equal(xxe.ok, false);
  assert.match((xxe as { reason: string }).reason, /could not be converted/);
});

test("an SVG cannot make the conversion fetch from the network or read another file", async () => {
  const hits: string[] = [];
  const server = createServer((q, s) => {
    hits.push(q.url ?? "");
    s.end("x");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  try {
    // A real PNG on disk that the SVG tries to draw, by absolute path, file URL and relative path.
    const root = mkdtempSync(join(tmpdir(), "kq-svg-ext-"));
    roots.push(root);
    const { png } = await import("./kq-test-support.js");
    writeFileSync(join(root, "secret.png"), png(30, 0));
    const draw = (href: string) =>
      svgOf(
        `width="30pt" height="30pt"`,
        `<image width="30" height="30" href="${href}"/><image width="30" height="30" xlink:href="${href}"/>`,
      );
    const blank = pngOf(await project(svgOf(`width="30pt" height="30pt"`, ``)).run());
    for (const href of [
      `http://127.0.0.1:${port}/a.png`,
      `file://${join(root, "secret.png")}`,
      join(root, "secret.png"),
      `../../../../../../..${join(root, "secret.png")}`,
    ]) {
      const p = project(draw(href));
      const out = pngOf(await p.run());
      assert.ok(out.equals(blank), `an image at ${href} is not drawn`);
    }
    const css = await project(
      svgOf(
        `width="30pt" height="30pt"`,
        `<style>@import url("http://127.0.0.1:${port}/c.css");</style>`,
      ),
    ).run();
    assert.ok(css.ok);
    const entity = await project(
      svgOf(
        `width="30pt" height="30pt"`,
        ``,
        `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "http://127.0.0.1:${port}/x">]>`,
      ),
    ).run();
    assert.ok(entity.ok, "an entity declared and not used is harmless");
    assert.deepEqual(hits, [], "no request reached the server");
  } finally {
    server.close();
  }
});

test("an SVG cannot hide the address of a picture of this computer behind an entity", async () => {
  const { png } = await import("./kq-test-support.js");
  const root = mkdtempSync(join(tmpdir(), "kq-svg-hid-"));
  roots.push(root);
  const secret = join(root, "secret.png");
  writeFileSync(secret, png(30, 0));
  const size = `width="30pt" height="30pt"`;
  const blank = pngOf(await project(svgOf(size, ``)).run());
  const doctype = (entity: string) => `<?xml version="1.0"?><!DOCTYPE svg [${entity}]>`;
  const image = (href: string) => `<image width="30" height="30" href="${href}"/>`;
  // The address alone: it is taken away with the attribute.
  const plain = await project(
    svgOf(size, image("&at;"), doctype(`<!ENTITY at "${secret}">`)),
  ).run();
  assert.ok(pngOf(plain).equals(blank));
  // The whole mark, as it is or with its letters as numbers: refused.
  for (const mark of [
    image(secret),
    image(secret).replace("<", "&#60;").replace("href", "&#104;ref"),
  ]) {
    const r = await project(svgOf(size, "&m;", doctype(`<!ENTITY m '${mark}'>`))).run();
    assert.match((r as { reason: string }).reason, /an entity with marks/);
  }
  // A drawing inside the drawing reads nothing either.
  const inner = Buffer.from(svgOf(size, image(secret))).toString("base64");
  const nested = await project(svgOf(size, image(`data:image/svg+xml;base64,${inner}`))).run();
  assert.ok(pngOf(nested).equals(blank));
});

test("an SVG drawn with an embedded data image keeps it", async () => {
  const { png } = await import("./kq-test-support.js");
  const data = png(30, 0).toString("base64");
  const blank = pngOf(await project(svgOf(`width="30pt" height="30pt"`, ``)).run());
  const drawn = pngOf(
    await project(
      svgOf(
        `width="30pt" height="30pt"`,
        `<image width="30" height="30" href="data:image/png;base64,${data}"/>`,
      ),
    ).run(),
  );
  assert.ok(!drawn.equals(blank));
});

test("a nested-entity bomb is stopped by the parser or the time limit, never run to the end", async () => {
  const lol = (n: number) =>
    Array.from({ length: n }, (_, i) => `<!ENTITY l${i + 1} "${`&l${i};`.repeat(10)}">`).join("");
  const bomb = svgOf(
    `width="10pt" height="10pt"`,
    `<text>&l8;</text>`,
    `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY l0 "lol">${lol(8)}]>`,
  );
  const started = Date.now();
  const r = await project(bomb).run();
  assert.ok(Date.now() - started < 35_000);
  assert.ok(r.ok || /could not be converted|took longer/.test((r as { reason: string }).reason));
});

test("a conversion that takes longer than the limit is stopped and refused", async () => {
  const r = await project(svgOf(`width="100pt" height="50pt"`)).run({ svgTimeoutMs: 1 });
  assert.equal(r.ok, false);
  assert.match((r as { reason: string }).reason, /took longer than/);
});

test("text in the SVG is drawn with the computer's fonts", async () => {
  const blank = pngOf(await project(svgOf(`width="120pt" height="30pt"`, ``)).run());
  const text = pngOf(
    await project(
      svgOf(
        `width="120pt" height="30pt"`,
        `<text x="4" y="20" font-size="16" fill="#000">Stress amplitude</text>`,
      ),
    ).run(),
  );
  assert.ok(!text.equals(blank), "the text is drawn");
});
