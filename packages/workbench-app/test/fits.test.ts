import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lit } from "../src/renderer/viewers/fits/light.ts";
import { placeAt, type Sky, written } from "../src/renderer/viewers/fits/sky.ts";
import { brought, moved, seen, under, whole } from "../src/renderer/viewers/fits/view.ts";

/** The picture of the fixture `field.fits`, and where astropy says that four of its points are. */
const turn = (20 * Math.PI) / 180;
const [c, s, k] = [Math.cos(turn), Math.sin(turn), 1.1e-4];
const sky: Sky = {
  frame: "equatorial",
  first: 0,
  pixel: [32.5, 24.5],
  place: [10.6847, 41.269],
  matrix: [-k * c, k * s, k * s, k * c],
};

test("a point of a picture is where astropy says it is in the sky", () => {
  const truth = JSON.parse(
    readFileSync(
      new URL("../../workbench-server/src/fixtures/fits/truth.json", import.meta.url),
      "utf8",
    ),
  ) as { sky: [number, number, number, number][] };
  for (const [x, y, longitude, latitude] of truth.sky) {
    // astropy counts from 0.
    const [east, north] = placeAt(sky, x + 1, y + 1);
    assert.ok(Math.abs(east - longitude) < 1e-9, `${east} is not ${longitude}`);
    assert.ok(Math.abs(north - latitude) < 1e-9, `${north} is not ${latitude}`);
  }
});

test("a place is written in hours and degrees, and its seconds never read 60", () => {
  assert.equal(written(sky, [10.68471, 41.26875]), "00h42m44.33s +41°16′07.5″");
  assert.equal(written(sky, [359.99999999, -0.99999999]), "00h00m00.00s −01°00′00.0″");
  assert.equal(written({ ...sky, frame: "galactic" }, [121.17, -21.5]), "l 121.1700° b −21.5000°");
});

test("the first row of the file is the lowest, the numbers past the ends have their light, and no number has none", () => {
  const values = Float32Array.of(0, 10, 5, Number.NaN, 99, -99);
  const pixels = lit(
    { width: 2, height: 3, values },
    { low: 0, high: 10, curve: "linear", tint: "greys" },
  );
  const seenAt = (n: number) => [pixels[4 * n], pixels[4 * n + 3]];
  assert.deepEqual(seenAt(4), [0, 255]);
  assert.deepEqual(seenAt(5), [255, 255]);
  assert.ok(Math.abs((seenAt(2)[0] ?? 0) - 127) <= 1);
  assert.deepEqual(seenAt(3), [0, 0]);
  assert.deepEqual(
    [seenAt(0), seenAt(1)],
    [
      [255, 255],
      [0, 255],
    ],
  );
});

test("what is under the pointer stays there when the picture is brought near, and it is never lost", () => {
  const picture = { width: 2000, height: 1000 };
  const screen = { width: 800, height: 600 };
  const all = whole(picture, screen);
  assert.deepEqual(seen(all, picture, screen), { x: 0, y: 0, width: 2000, height: 1000 });
  const at = { width: 200, height: 250 };
  const near = brought(all, 4, at, picture, screen);
  const [before, after] = [under(all, at, screen), under(near, at, screen)];
  assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) < 1e-9);
  const far = moved(near, -1e6, 1e6, picture);
  assert.deepEqual([far.x, far.y], [2000, 1000]);
  assert.ok(brought(all, 1e9, at, picture, screen).scale <= 64);
});
