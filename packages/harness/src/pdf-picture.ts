/** A page of a PDF as a picture, for a format that cannot hold a PDF. The library draws in this process; nothing is sent. */
export const PICTURE_DPI = 300;

/** The PNG of a page at `PICTURE_DPI`, or `undefined` where the PDF cannot be drawn. */
export async function pictureOfPage(file: string, page = 1): Promise<Buffer | undefined> {
  try {
    const { LiteParse } = await import("@llamaindex/liteparse");
    const parser = new LiteParse({ ocrEnabled: false, dpi: PICTURE_DPI, quiet: true });
    return (await parser.screenshot(file, [page]))[0]?.imageBuffer;
  } catch {
    return undefined;
  }
}
