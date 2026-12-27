import { isPanelPicture } from "@kinquiria/formats";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useState } from "react";
import { messageOf } from "../../bridge/refusal";
import { BinaryFacts } from "../../ui/Facts";
import { Icon } from "../../ui/Icon";
import { baseName, formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useLegacyRead } from "../shared/legacyRead";
import { useContribution } from "../shared/useContribution";
import { usePutFile } from "../shared/usePutFile";
import type { ViewerProps } from "../types";

/** An image, drawn through `<img>` only: an SVG's scripts and links never run there. */
export default function ImageViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { read, error } = useLegacyRead(host, document.path, document.revision);
  const [real, setReal] = useState(false);
  const [shape, setShape] = useState<string>();
  const [pixels, setPixels] = useState<{ width: number; height: number }>();
  const [refused, setRefused] = useState<string>();
  const size = formatBytes(document.read.bytes);
  /** The data behind a chart (ADR-0082): nothing is known of its axes, so the person says two values of each. */
  const extract = async (picture: { width: number; height: number }) => {
    const name = baseName(document.path);
    const none = { label: "", scale: "linear", known: [] };
    try {
      const { path } = await host.request("charts.create", {
        name: name.replace(/\.[^.]+$/, ""),
        chart: {
          version: 1,
          kind: "points",
          source: { name, work: "", path: document.path },
          picture: { path: document.path, ...picture },
          x: none,
          y: none,
          series: [{ name: t`Series ${1}`, axis: "y", points: [] }],
        },
      });
      host.openAt(path, 1);
    } catch (failure) {
      setRefused(messageOf(failure));
    }
  };
  /** A figure with this picture as its first panel (ADR-0088). */
  const compose = async () => {
    const name = `${baseName(document.path).replace(/\.[^.]+$/, "")}-panels`;
    try {
      const { path } = await host.request("figures.create", { name, pictures: [document.path] });
      host.openAt(path, 1);
    } catch (failure) {
      setRefused(messageOf(failure));
    }
  };
  const put = usePutFile(
    host,
    document.path,
    isPanelPicture(document.path)
      ? undefined
      : t`Only a PNG, a JPEG or an SVG can go into a manuscript.`,
  );
  useContribution(
    host,
    {
      ...(shape === undefined ? {} : { size: `${shape}, ${size}` }),
      menu: lookMenu(host, [
        { label: t`Fit to the window`, keys: "Ctrl+0", run: () => setReal(false) },
        { label: t`Real size`, keys: "Ctrl+1", run: () => setReal(true) },
        "-",
        {
          label: t`Extract data…`,
          icon: "table",
          ...(pixels === undefined
            ? { reason: t`The picture is not on screen yet.` }
            : { run: () => void extract(pixels) }),
        },
        {
          label: t`New figure of several panels…`,
          icon: "columns",
          ...(isPanelPicture(document.path)
            ? { run: () => void compose() }
            : { reason: t`Only a PNG, a JPEG or an SVG can be a panel.` }),
        },
        put.row,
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
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
            setShape(`${naturalWidth} × ${naturalHeight}`);
            setPixels(
              naturalWidth > 0 && naturalHeight > 0
                ? { width: naturalWidth, height: naturalHeight }
                : undefined,
            );
          }}
        />
        {put.notice}
        {refused !== undefined && (
          <p className="notice is-error" role="alert">
            <Icon name="alert" />
            {refused}
          </p>
        )}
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
