import { Trans, useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";

/** The tallest it is drawn; a longer page scrolls inside. */
const MAX_HEIGHT = 640;

/**
 * An output that is a page, as an interactive figure is: drawn in a frame of its own, where its code runs without access to
 * the application, to the files or to the network (`public/output-frame.html`). What it says back is only its height, and that
 * something of the network was refused.
 */
export function HtmlOutput({ html, cell }: { html: string; cell: number }) {
  const { t } = useLingui();
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(0);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (target === null || target === undefined || event.source !== target) return;
      const said = (event.data as { output?: Record<string, unknown> } | null)?.output;
      if (said?.ready === true) target.postMessage({ html }, "*");
      if (typeof said?.height === "number" && Number.isFinite(said.height))
        setHeight(Math.min(Math.max(said.height, 0), MAX_HEIGHT));
      if (said?.refused === true) setRefused(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [html]);
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup's markup is a div with role="group" (notebook-output.html)
    <div className="out-frame" role="group" aria-label={t`Interactive output of cell ${cell}`}>
      <iframe
        ref={frame}
        src="./output-frame.html"
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        title={t`Page of cell ${cell}`}
        style={{ height }}
      />
      <p className="meta">
        {refused ? (
          <Trans>
            Part of it is on the network, which it has no access to here. JupyterLab shows it whole.
          </Trans>
        ) : (
          <Trans>It is shown on its own, without access to your files or to the network.</Trans>
        )}
      </p>
    </div>
  );
}
