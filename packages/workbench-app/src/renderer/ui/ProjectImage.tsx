import { useRequest } from "../bridge/bridge";
import { pathFrom } from "./paths";

/** An image that a text of the project names, read through the bridge; where there is none to draw, its words stand for it. */
export function ProjectImage({ from, src, alt }: { from: string; src: string; alt: string }) {
  const path = pathFrom(from, src);
  const { data } = useRequest("files.read", path === undefined || path === "" ? null : { path });
  return data?.kind === "image" ? <img src={data.dataUrl} alt={alt} /> : <span>{alt}</span>;
}
