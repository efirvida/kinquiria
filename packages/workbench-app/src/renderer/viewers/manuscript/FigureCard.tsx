import { Trans, useLingui } from "@lingui/react/macro";
import { useLayoutEffect, useRef, useState } from "react";
import { listOf } from "../../i18n/list";
import type { HostApi } from "../types";
import { type KeptChoice, madeBy, whyNot } from "./references";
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
  const { t } = useLingui();
  const node = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number>();
  const lost = figure.state !== "kept";
  const url = usePicture(host, lost ? undefined : figure.artifact);
  // Over the name; under it when there is no room over it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the picture changes the height.
  useLayoutEffect(() => {
    const height = node.current?.offsetHeight ?? 0;
    setTop(at.top - height - 4 >= 4 ? at.top - height - 4 : at.bottom + 4);
  }, [at.top, at.bottom, url]);
  return (
    <div className="ms-hover" role="tooltip" ref={node} style={{ top: top ?? -9999 }}>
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
          {figure.newer !== undefined && (
            <span className="is-inconclusive">
              <Trans>There is a newer one. The PDF shows this one until you choose it.</Trans>
            </span>
          )}
          {figure.oldData !== undefined && (
            <span className="is-inconclusive">
              {t`Made with an earlier version of ${listOf(figure.oldData)}.`}
            </span>
          )}
        </>
      )}
    </div>
  );
}
