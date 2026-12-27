import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatBytes } from "../../ui/paths";
import { lookMenu } from "../../viewers/shared/fileMenu";
import { useContribution } from "../../viewers/shared/useContribution";
import type { ViewerProps } from "../../viewers/types";
import { type AskedPlace, Reader, type ReaderSide } from "./Reader";

/** A file opens at its start: nothing asks for a page of it. */
const AT_THE_START: AskedPlace = { page: undefined, quote: undefined, hash: "" };

/**
 * The reader as the viewer of a PDF of the project: the tab, the facts and the agent are those of every file, and the notes
 * are a tab more of the dock. They are drawn from here into that tab, so that they change with the pages.
 */
export default function FileReader({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const { path } = document;
  const [pages, setPages] = useState<number>();
  const target = useMemo(() => ({ path }), [path]);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const panel = useMemo(
    () => <div ref={setDock} className="np-dock" style={{ display: "contents" }} />,
    [],
  );
  const bytes = formatBytes(document.read.bytes);
  const size =
    pages === undefined
      ? bytes
      : `${t`${plural(pages, { one: "# page", other: "# pages" })}`}, ${bytes}`;
  useContribution(host, { size, menu: lookMenu(host), notes: { panel } }, `${path} ${size}`);
  const latest = useRef(host);
  latest.current = host;
  const side = useMemo<ReaderSide>(
    () => ({
      show: (tab) => latest.current.showDock(tab === "reference" ? "details" : tab),
      ask: (about, text) => void latest.current.ask(text, about?.told),
    }),
    [],
  );
  return (
    <Reader
      target={target}
      asked={AT_THE_START}
      side={side}
      isCurrent={host.isCurrent}
      onPages={setPages}
    >
      {({ body, frame, notes }) => (
        <>
          <div
            className="rd-main rd-in-file"
            ref={(element) => {
              frame.current = element;
            }}
          >
            {body}
          </div>
          {dock !== null && createPortal(notes, dock)}
        </>
      )}
    </Reader>
  );
}
