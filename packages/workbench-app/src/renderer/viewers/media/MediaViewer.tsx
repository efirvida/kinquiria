import { BinaryFacts } from "../../ui/Facts";
import { Unavailable } from "../../ui/Unavailable";
import { baseName } from "../../ui/paths";
import type { ViewerProps } from "../types";

/** The address the desktop app serves a project file at (main's `kq-file:` scheme, with `Range`, so seeking works). */
const streamUrl = (path: string): string =>
  `kq-file://project/${path.split("/").map(encodeURIComponent).join("/")}`;

/** Audio and video played by the browser's own element, streamed from the project: nothing is copied into a message. */
export default function MediaViewer({ document }: ViewerProps) {
  const { path, read } = document;
  const kind = read.mediaType?.startsWith("audio/") ? "audio" : "video";
  // The browser build has no stream address for the page yet: say so, and still give the facts.
  if (window.workbench === undefined)
    return (
      <div className="file-facts">
        <BinaryFacts bytes={read.bytes} mediaType={read.mediaType} />
        <Unavailable title="Playing here">The player runs in the desktop app.</Unavailable>
      </div>
    );
  return (
    <div className="media-stage">
      {kind === "video" ? (
        <div className="media-frame">
          {/* biome-ignore lint/a11y/useMediaCaption: a project's own recording has no caption track to offer */}
          <video
            className="media-el"
            aria-label={baseName(path)}
            controls
            preload="metadata"
            src={streamUrl(path)}
          />
        </div>
      ) : (
        <div className="media-audio">
          {/* biome-ignore lint/a11y/useMediaCaption: a project's own recording has no caption track to offer */}
          <audio
            className="media-el"
            aria-label={baseName(path)}
            controls
            preload="metadata"
            src={streamUrl(path)}
          />
        </div>
      )}
    </div>
  );
}
