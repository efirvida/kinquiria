import { BinaryFacts } from "../../ui/Facts";
import type { ViewerProps } from "../types";

/** A file that is only bytes: what is known of it, and where it can be opened (files-media.html). */
export default function BinaryViewer({ document }: ViewerProps) {
  return (
    <div className="file-facts">
      <BinaryFacts
        bytes={document.read.bytes}
        mediaType={document.read.mediaType ?? "application/octet-stream"}
      />
      <p className="meta">
        Files cannot show this file. Open it in the application your system uses for it.
      </p>
    </div>
  );
}
