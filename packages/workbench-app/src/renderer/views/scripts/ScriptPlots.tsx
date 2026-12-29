import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { createPortal } from "react-dom";
import { messageOf, useBridge } from "../../bridge/bridge";
import { Figure, imageOf } from "../../outputs/Figure";
import { KeptLabel } from "../../outputs/Outputs";
import { baseName } from "../../outputs/types";
import { Failure } from "../../ui/Failure";
import { Icon } from "../../ui/Icon";
import { NoteDialog } from "../../ui/NoteDialog";
import { clock } from "../../ui/when";
import type { Plot } from "./consoles";

const keyOf = (plot: Plot): string => `${plot.entry.id}-${plot.output}`;

/** The plots of a console, one at a time (analysis.html, Results): the last one drawn, until the person goes to another. */
export function ScriptPlots({
  plots,
  script,
  keeps = true,
}: {
  plots: readonly Plot[];
  script: string;
  /** One can be kept in the project, and be in a note. */
  keeps?: boolean;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  // The person stays on a plot they went back to while there is no newer one; a new plot is shown as it comes.
  const [chosen, setChosen] = useState<{ key: string; of: number }>();
  const [kept, setKept] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [noting, setNoting] = useState(false);
  const found = chosen?.of === plots.length ? plots.findIndex((p) => keyOf(p) === chosen.key) : -1;
  const at = found < 0 ? plots.length - 1 : found;
  const plot = plots[at];
  if (plot === undefined) return null;
  const show = (to: number) => {
    const next = plots[to];
    if (next !== undefined) setChosen({ key: keyOf(next), of: plots.length });
  };
  const place = { console: plot.entry.console, id: plot.entry.id, output: plot.output };
  const src = imageOf(plot.data);
  const name = baseName(plot.entry.path ?? script);
  const ranAt = clock(new Date(plot.entry.at));
  const number = at + 1;
  const total = plots.length;
  const file = kept[keyOf(plot)];
  const keep = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      const { artifact } = await bridge.request("console.keepOutput", place);
      setKept((now) => ({ ...now, [keyOf(plot)]: artifact.file }));
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="an-plots">
      <div className="an-h">
        <h2 className="section-label">
          <Trans>Plots</Trans>
        </h2>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          disabled={at === 0}
          aria-label={t`Previous plot`}
          title={t`Previous plot`}
          onClick={() => show(at - 1)}
        >
          <Icon name="arrow-left" />
        </button>
        <span className="meta">{t`${number} of ${total}`}</span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          disabled={at === total - 1}
          aria-label={t`Next plot`}
          title={t`Next plot`}
          onClick={() => show(at + 1)}
        >
          <Icon name="arrow-right" />
        </button>
      </div>
      {src !== undefined && (
        <Figure src={src} metadata={plot.metadata} alt={t`Plot ${number} of ${name}`} />
      )}
      {keeps && (
        <div className="ref-actions">
          {file === undefined ? (
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() => void keep()}
            >
              <Icon name="pin" />
              <Trans>Keep</Trans>
            </button>
          ) : (
            <p className="kept" role="status">
              <KeptLabel files={[file]} />
            </p>
          )}
          <button className="btn btn-sm btn-ghost" type="button" onClick={() => setNoting(true)}>
            <Icon name="pencil" />
            <Trans>Make a note</Trans>
          </button>
        </div>
      )}
      {failure !== undefined && <Failure>{failure}</Failure>}
      {noting &&
        createPortal(
          <NoteDialog
            suggested={t`${name}, plot ${number}`}
            about={t`About the plot of ${name}, run at ${ranAt}. The plot is kept with it.`}
            create={(note) =>
              bridge.request("references.create", { from: "console", ...place, ...note })
            }
            onCancel={() => setNoting(false)}
            onMade={() => {
              setNoting(false);
              // It is kept with the note: asking again answers with the same file.
              void keep();
            }}
          />,
          document.body,
        )}
    </div>
  );
}
