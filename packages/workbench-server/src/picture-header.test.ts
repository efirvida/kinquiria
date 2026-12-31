import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { asStored, pictureHeader } from "./picture-header.js";

const dots = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background: "#336699" } });

describe("what the first bytes of a picture say", () => {
  it("is the size of a PNG, with and without transparency", async () => {
    assert.deepEqual(pictureHeader(await dots(832, 520, 4).png().toBuffer()), {
      format: "png",
      width: 832,
      height: 520,
      orientation: 1,
    });
    assert.deepEqual(pictureHeader(await dots(3, 7).png({ palette: true }).toBuffer()), {
      format: "png",
      width: 3,
      height: 7,
      orientation: 1,
    });
  });

  it("is the size of a JPEG as it is stored, and how the camera turned it", async () => {
    assert.deepEqual(pictureHeader(await dots(300, 150).jpeg().toBuffer()), {
      format: "jpeg",
      width: 300,
      height: 150,
      orientation: 1,
    });
    for (const orientation of [3, 6, 8])
      assert.deepEqual(
        pictureHeader(await dots(40, 20).withMetadata({ orientation }).jpeg().toBuffer()),
        { format: "jpeg", width: 40, height: 20, orientation },
        String(orientation),
      );
    assert.equal(
      pictureHeader(await dots(40, 20).jpeg({ progressive: true }).toBuffer())?.width,
      40,
      "a progressive one",
    );
  });

  it("says the same as the library of pictures does of a PNG that was turned", async () => {
    const turned = await dots(40, 20).withMetadata({ orientation: 6 }).png().toBuffer();
    assert.equal(pictureHeader(turned)?.orientation, (await sharp(turned).metadata()).orientation);
  });

  it("is nothing for what is neither, or is cut short", async () => {
    const png = await dots(8, 8).png().toBuffer();
    const jpeg = await dots(8, 8).jpeg().toBuffer();
    assert.equal(
      pictureHeader(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")),
      undefined,
    );
    assert.equal(pictureHeader(Buffer.alloc(0)), undefined);
    assert.equal(pictureHeader(png.subarray(0, 20)), undefined);
    assert.equal(pictureHeader(jpeg.subarray(0, 30)), undefined);
    assert.equal(pictureHeader(await dots(8, 8).webp().toBuffer()), undefined);
    assert.equal(pictureHeader(await dots(8, 8).gif().toBuffer()), undefined);
    const lying = Buffer.from(jpeg);
    lying.writeUInt16BE(0xffff, 4);
    assert.equal(pictureHeader(lying), undefined, "a length past the end");
  });

  it("takes the word of the camera out of a picture, and leaves its dots as they were", async () => {
    for (const format of ["jpeg", "png"] as const) {
      const turned = await dots(40, 20).withMetadata({ orientation: 6 })[format]().toBuffer();
      const stored = asStored(turned);
      assert.equal(stored.length, turned.length, format);
      assert.equal(pictureHeader(stored)?.orientation, 1, format);
      // The library reads it whole (the sum of a chunk of a PNG is right), as it is stored.
      const read = await sharp(stored).metadata();
      assert.deepEqual([read.width, read.height, read.orientation], [40, 20, 1], format);
      assert.deepEqual(
        await sharp(stored).raw().toBuffer(),
        await sharp(turned).raw().toBuffer(),
        format,
      );
    }
    const plain = await dots(8, 8).png().toBuffer();
    assert.equal(asStored(plain), plain, "nothing to take out");
  });
});
