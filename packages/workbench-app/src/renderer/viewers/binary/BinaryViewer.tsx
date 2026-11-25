import { BinaryFacts } from "../../ui/Facts";
import type { ViewerProps } from "../types";

/** A file that is only bytes: what is known of it. */
export default function BinaryViewer({ document }: ViewerProps) {
  return <BinaryFacts bytes={document.read.bytes} mediaType={document.read.mediaType} />;
}
