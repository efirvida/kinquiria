import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { BinaryFacts } from "../../ui/Facts";
import { Icon } from "../../ui/Icon";
import { baseName, formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useLegacyRead } from "../shared/legacyRead";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

/** An image, drawn through `<img>` only: an SVG's scripts and links never run there. */
export default function ImageViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { read, error } = useLegacyRead(host, document.path, document.revision);
  const [real, setReal] = useState(false);
  const [shape, setShape] = useState<string>();
  const size = formatBytes(document.read.bytes);
  useContribution(
    host,
    {
      ...(shape === undefined ? {} : { size: `${shape}, ${size}` }),
      menu: lookMenu(host, [
        { label: t`Fit to the window`, keys: "Ctrl+0", run: () => setReal(false) },
        { label: t`Real size`, keys: "Ctrl+1", run: () => setReal(true) },
      ]),
    },
    `${shape} ${size} ${t`Real size`}`,
  );
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || !host.isCurrent()) return;
      if (event.key !== "0" && event.key !== "1") return;
      event.preventDefault();
      setReal(event.key === "1");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [host]);
  if (read?.kind === "image")
    return (
      <div className="media-stage">
        <img
          className={real ? "pic is-real" : "pic"}
          src={read.dataUrl}
          alt={baseName(document.path)}
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
            setShape(`${naturalWidth} × ${naturalHeight}`)
          }
        />
      </div>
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
