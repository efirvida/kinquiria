import { Trans } from "@lingui/react/macro";
import { useOverOrUnder } from "../shared/over-or-under";
import type { HostApi } from "../types";
import { type KeptChoice, madeBy, sinceKept, whyNot } from "./references";
import { usePicture } from "./usePicture";

/** What a kept figure is, over its name in the text (files-manuscript.html #hover, #hover-lost). */
export function FigureCard({
  figure,
  at,
  host,
}: {
  figure: KeptChoice;
  /** The line of the name, from the top of the editor. */
  at: { readonly top: number; readonly bottom: number };
  host: HostApi;
}) {
  const lost = figure.state !== "kept";
  const url = usePicture(host, lost ? undefined : figure.artifact);
  const { node, top } = useOverOrUnder(at, url, 4);
  return (
    <div className="ms-hover" role="tooltip" ref={node} style={{ top }}>
      {url !== undefined && <img src={url} alt="" />}
      <b>{figure.title || figure.id}</b>
      {figure.state === "changed" ? (
        <>
          <span className="is-inconclusive">
            <Trans>It changed since it was kept, so the PDF shows ?? in its place.</Trans>
          </span>{" "}
          <Trans>Keep it again in the notebook.</Trans>
        </>
      ) : lost ? (
        <span className="is-inconclusive">{whyNot(figure)}</span>
      ) : (
        <>
          <span className="meta">{madeBy(figure)}</span>
          {sinceKept(figure).map((words) => (
            <span className="is-inconclusive" key={words}>
              {words}
            </span>
          ))}
        </>
      )}
    </div>
  );
}
