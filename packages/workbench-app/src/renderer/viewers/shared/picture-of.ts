import { RAMP } from "./ramp";

/** The view as it goes on paper: on white, with the colours and what they are under it. A PNG, in base 64. */
export function pictureOf(
  view: HTMLCanvasElement,
  key?: {
    readonly name: string;
    readonly from: string;
    readonly to: string;
    /** From the least to the greatest: viridis when it is not said. */
    readonly colours?: readonly string[];
  },
): string {
  const page = document.createElement("canvas");
  const size = Math.max(14, Math.round(view.width / 55));
  const foot = key === undefined ? 0 : size * 4;
  page.width = view.width;
  page.height = view.height + foot;
  const pen = page.getContext("2d");
  if (pen === null) return "";
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, page.width, page.height);
  pen.drawImage(view, 0, 0);
  if (key !== undefined) {
    const wide = Math.round(page.width * 0.36);
    const left = Math.round((page.width - wide) / 2);
    const top = view.height + size * 2;
    const shade = pen.createLinearGradient(left, 0, left + wide, 0);
    const colours = key.colours ?? RAMP;
    colours.forEach((one, at) => {
      shade.addColorStop(at / (colours.length - 1), one);
    });
    pen.fillStyle = shade;
    pen.fillRect(left, top, wide, size);
    pen.fillStyle = "#1a1a1a";
    pen.font = `${size}px sans-serif`;
    pen.textAlign = "center";
    pen.fillText(key.name, page.width / 2, top - size * 0.6);
    pen.textBaseline = "middle";
    pen.textAlign = "right";
    pen.fillText(key.from, left - size * 0.6, top + size / 2);
    pen.textAlign = "left";
    pen.fillText(key.to, left + wide + size * 0.6, top + size / 2);
  }
  return page.toDataURL("image/png").replace(/^data:[^,]*,/, "");
}
