/** Copy through the clipboard API, or a selection copy where the window may not use it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    document.body.append(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  }
}

/** The one request of the desktop program that this file needs: the page may not write a picture to the clipboard itself. */
export interface ImageClipboard {
  request(method: "clipboard.writeImage", params: { png: string }): Promise<boolean>;
}

/** Puts a picture in the clipboard as PNG, the one kind every program takes. False: it was not copied. */
export async function copyCanvas(
  canvas: HTMLCanvasElement,
  native: ImageClipboard,
): Promise<boolean> {
  const drawn = canvas.toDataURL("image/png");
  try {
    if (await native.request("clipboard.writeImage", { png: drawn.slice(drawn.indexOf(",") + 1) }))
      return true;
  } catch {
    // Not the desktop program: the browser's own clipboard, below.
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (blob === null) return false;
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return true;
}
