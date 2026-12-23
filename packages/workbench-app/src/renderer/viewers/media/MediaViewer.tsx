import { useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type SyntheticEvent, useRef, useState } from "react";
import { Icon } from "../../ui/Icon";
import { baseName, formatBytes } from "../../ui/paths";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";
import { clock, lengthOf } from "./clock";

/** The address the desktop app serves a project file at (main's `kq-file:` scheme, with `Range`, so seeking works). */
const streamUrl = (path: string): string =>
  `kq-file://project/${path.split("/").map(encodeURIComponent).join("/")}`;

/** The browser build has no address to stream a file from: the player is drawn, and says so. */
const STREAMS = window.workbench !== undefined;

/** Audio and video, streamed from the project: nothing is copied into a message. */
export default function MediaViewer({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { path, read } = document;
  const name = baseName(path);
  const video = !read.mediaType?.startsWith("audio/");
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const [shape, setShape] = useState("");
  const [failed, setFailed] = useState(false);
  const size = [...(length > 0 ? [lengthOf(length)] : []), shape, formatBytes(read.bytes)]
    .filter((part) => part !== "")
    .join(", ");
  useContribution(host, { size, menu: lookMenu(host) }, size);

  const toggle = () => {
    const { current } = player;
    if (current === null) return;
    if (current.paused) void current.play().catch(() => setFailed(true));
    else current.pause();
  };
  const events = {
    ref: player,
    className: "media-el",
    preload: "metadata" as const,
    src: STREAMS ? streamUrl(path) : undefined,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onTimeUpdate: (event: SyntheticEvent<HTMLMediaElement>) =>
      setAt(event.currentTarget.currentTime),
    onLoadedMetadata: (event: SyntheticEvent<HTMLMediaElement>) => {
      const media = event.currentTarget;
      if (Number.isFinite(media.duration)) setLength(media.duration);
      if (media instanceof HTMLVideoElement && media.videoWidth > 0)
        setShape(`${media.videoWidth} × ${media.videoHeight}`);
    },
    onError: () => setFailed(true),
  };
  const reason = !STREAMS
    ? t`Playing needs the desktop application.`
    : failed
      ? t`This recording cannot be played here.`
      : undefined;
  const play = playing ? t`Pause ${name}` : t`Play ${name}`;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Space plays and pauses, as the button does, wherever the focus is in the stage
    <div
      className="media-stage"
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== " " || event.target instanceof HTMLButtonElement) return;
        event.preventDefault();
        toggle();
      }}
    >
      {video ? (
        <div className="media-frame" role="img" aria-label={t`First image of ${name}`}>
          {/* biome-ignore lint/a11y/useMediaCaption: a project's own recording has no caption track to offer */}
          <video {...events} onClick={toggle} />
          {!playing && at === 0 && (
            <div className="media-poster">
              <Icon name="play" className="i-xl" />
            </div>
          )}
        </div>
      ) : (
        // biome-ignore lint/a11y/useMediaCaption: a project's own recording has no caption track to offer
        <audio {...events} />
      )}
      <div className="player">
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label={play}
          title={reason ?? (playing ? t`Pause (Space)` : t`Play (Space)`)}
          aria-disabled={reason === undefined ? undefined : true}
          onClick={reason === undefined ? toggle : undefined}
        >
          <Icon name={playing ? "square" : "play"} />
        </button>
        <input
          type="range"
          min={0}
          max={length || 1}
          step="any"
          value={at}
          aria-label={t`Place in ${name}`}
          aria-valuetext={clock(at)}
          disabled={length === 0}
          onChange={(event) => {
            const next = Number(event.target.value);
            setAt(next);
            if (player.current) player.current.currentTime = next;
          }}
        />
        <span className="meta tnum">
          {length === 0 ? (reason ?? "") : t`${clock(at)} of ${clock(length)}`}
        </span>
      </div>
    </div>
  );
}
