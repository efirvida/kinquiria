import { BinaryFacts } from "../../ui/Facts";
import type { ViewerProps } from "../types";

/** "Facts about the file": its size and its type, for a person who does not want its content drawn. */
export default function FactsViewer({ document }: ViewerProps) {
  return <BinaryFacts bytes={document.read.bytes} mediaType={document.read.mediaType} />;
}
