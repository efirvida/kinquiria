import type { ChartFile, Pixels } from "@kinquiria/formats";
import { useEffect, useState } from "react";
import type { TextHost } from "../types";

export interface ChartPicture {
  readonly url: string;
  readonly pixels: Pixels;
}

/** The picture of a chart, to look at and to measure on. An SVG is drawn once, at the size the chart was made with. */
export function useChartPicture(
  host: TextHost,
  picture: ChartFile["picture"] | undefined,
): { picture: ChartPicture | undefined; failed: boolean } {
  const [state, setState] = useState<{ path?: string; picture?: ChartPicture; failed?: boolean }>(
    {},
  );
  const path = picture?.path;
  const width = picture?.width ?? 0;
  const height = picture?.height ?? 0;
  useEffect(() => {
    if (path === undefined) return;
    let live = true;
    const load = async () => {
      const read = await host.request("files.read", { path });
      if (read.kind !== "image") throw new Error("not a picture");
      const image = new Image();
      image.src = read.dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const pen = canvas.getContext("2d", { willReadFrequently: true });
      if (pen === null) throw new Error("no canvas");
      // Paper under a picture that has none.
      pen.fillStyle = "white";
      pen.fillRect(0, 0, width, height);
      pen.drawImage(image, 0, 0, width, height);
      return { url: read.dataUrl, pixels: pen.getImageData(0, 0, width, height) };
    };
    load().then(
      (loaded) => live && setState({ path, picture: loaded }),
      () => live && setState({ path, failed: true }),
    );
    return () => {
      live = false;
    };
  }, [host, path, width, height]);
  const mine = state.path === path ? state : {};
  return { picture: mine.picture, failed: mine.failed === true };
}
