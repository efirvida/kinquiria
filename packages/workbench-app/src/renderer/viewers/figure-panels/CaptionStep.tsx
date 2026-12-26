import type { FigureFile } from "@kinquiria/formats";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import type { ReactNode } from "react";
import { HREF } from "../../route";
import { useAgentModel } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";
import { Line } from "../shared/parts";
import { Group, Words } from "./fields";

/** The caption and the alternative text, written by hand or proposed from the runs (figure-panels.html #caption, #proposed). */
export function CaptionStep({
  figure,
  recorded,
  asking,
  onAsk,
  change,
}: {
  figure: FigureFile;
  /** Whether a run that made one of the pictures is recorded; nothing while that is being read. */
  recorded: boolean | undefined;
  asking: boolean;
  onAsk(): void;
  change(figure: FigureFile, field?: string): void;
}) {
  const { t } = useLingui();
  const model = useAgentModel();
  const { proposed, ...own } = figure;
  const why: ReactNode =
    model.state === "none" ? (
      <Trans>
        The agent needs a model. You can write both yourself, or{" "}
        <a href={HREF["settings-models"]}>set up a model</a>.
      </Trans>
    ) : model.state === "blocked" ? (
      model.why
    ) : recorded === false ? (
      <Trans>No run that made these pictures is recorded, so there is nothing to read.</Trans>
    ) : undefined;
  const off = why !== undefined || recorded !== true || model.state !== "ready" || asking;
  const leftOut = proposed?.leftOut ?? 0;
  return (
    <>
      {proposed && (
        <section className="cd-suggest" aria-labelledby="fp-suggest">
          <h2 id="fp-suggest">
            <Icon name="sparkle" />
            <Trans>What the agent proposes</Trans>
          </h2>
          <dl className="fx-facts">
            {proposed.caption !== "" && (
              <>
                <dt>
                  <Trans>Caption</Trans>
                </dt>
                <dd className="fp-words">{proposed.caption}</dd>
              </>
            )}
            {proposed.alt !== "" && (
              <>
                <dt>
                  <Trans>Alternative text</Trans>
                </dt>
                <dd className="fp-words">{proposed.alt}</dd>
              </>
            )}
          </dl>
          {leftOut > 0 && (
            <Line icon="info">
              <Plural
                value={leftOut}
                one="# sentence was left out: it had a number that is not in what was recorded."
                other="# sentences were left out: they had numbers that are not in what was recorded."
              />
            </Line>
          )}
          <div className="cd-actions">
            <button
              className="btn btn-sm btn-primary"
              type="button"
              onClick={() =>
                change({
                  ...own,
                  caption: proposed.caption || own.caption,
                  alt: proposed.alt || own.alt,
                })
              }
            >
              <Trans>Use it</Trans>
            </button>
            <button className="btn btn-sm" type="button" onClick={() => change(own)}>
              <Trans>Not now</Trans>
            </button>
          </div>
        </section>
      )}
      <Group title={t`Words of the figure`}>
        <Words
          label={t`Caption`}
          rows={5}
          value={figure.caption}
          onChange={(caption) => change({ ...figure, caption }, "caption")}
        />
        <Words
          label={t`Alternative text`}
          help={t`For a person who cannot see it.`}
          rows={4}
          value={figure.alt}
          onChange={(alt) => change({ ...figure, alt }, "alt")}
        />
      </Group>
      {!proposed && (
        <>
          <div className="cd-actions">
            <button
              className="btn btn-sm btn-ask"
              type="button"
              aria-disabled={off || undefined}
              aria-busy={asking || undefined}
              onClick={() => {
                if (!off) onAsk();
              }}
            >
              <Icon name="sparkle" />
              <Trans>Ask the agent to propose both</Trans>
            </button>
          </div>
          <Line icon="info">
            {why ?? (
              <Trans>
                It reads the code and the output recorded for these panels, and nothing else.
              </Trans>
            )}
          </Line>
        </>
      )}
    </>
  );
}
