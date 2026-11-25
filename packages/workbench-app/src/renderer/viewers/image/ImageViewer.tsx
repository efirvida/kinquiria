import { BinaryFacts } from "../../ui/Facts";
import { Icon } from "../../ui/Icon";
import { baseName } from "../../ui/paths";
import { useLegacyRead } from "../shared/legacyRead";
import type { ViewerProps } from "../types";

/** An image, drawn through `<img>` only: an SVG's scripts and links never run there. */
export default function ImageViewer({ document, host }: ViewerProps) {
  const { read, error } = useLegacyRead(host, document.path, document.revision);
  if (read?.kind === "image")
    return (
      <figure className="image-view">
        <img src={read.dataUrl} alt={baseName(document.path)} />
      </figure>
    );
  // An image above what is sent as a data URL is shown as the file it is.
  if (read !== undefined)
    return <BinaryFacts bytes={document.read.bytes} mediaType={document.read.mediaType} />;
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      {error}
    </p>
  );
}
