import { type SyntheticEvent, useState } from "react";
import { askedGround, type Ground, measuredGround } from "./ground";

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const joined = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((part) => typeof part === "string")
      ? value.join("")
      : undefined;

/** The address of the image an output holds, or nothing. An SVG is drawn as an image too, so nothing in it runs. */
export function imageOf(data: Readonly<Record<string, unknown>>): string | undefined {
  const svg = joined(data["image/svg+xml"]);
  if (svg !== undefined) return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const png = joined(data["image/png"])?.replace(/\s+/g, "");
  return png !== undefined && BASE64.test(png) ? `data:image/png;base64,${png}` : undefined;
}

/** Looks at the image as it is drawn; one that cannot be read keeps the page's ground. */
function look(image: HTMLImageElement): Ground | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const paper = canvas.getContext("2d", { willReadFrequently: true });
  if (paper === null || image.naturalWidth === 0) return undefined;
  try {
    paper.drawImage(image, 0, 0, canvas.width, canvas.height);
    return measuredGround(paper.getImageData(0, 0, canvas.width, canvas.height).data);
  } catch {
    return undefined;
  }
}

/** A figure of an output, on the ground it is read on: a transparent one with dark ink is not lost in the dark theme. */
export function Figure({ src, metadata, alt }: { src: string; metadata: unknown; alt: string }) {
  const asked = askedGround(metadata);
  const [seen, setSeen] = useState<{ src: string; ground: Ground | undefined }>();
  const ground = asked ?? (seen?.src === src ? seen.ground : undefined);
  const onLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    if (asked === undefined) setSeen({ src, ground: look(event.currentTarget) });
  };
  return (
    <figure className={`plot${ground === undefined ? "" : ` needs-${ground}`}`}>
      <img className="nb-image" src={src} alt={alt} onLoad={onLoad} />
    </figure>
  );
}
