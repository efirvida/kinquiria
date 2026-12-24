import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Composer } from "./Composer";
import type { Mention } from "./types";
import { type ModelChoice, useModels } from "./useModels";

/** The page of a new session (agent.html `#start`): the question first, then what one can begin with. */
export function StartPage({
  onlyMySources,
  onStart,
}: {
  onlyMySources: boolean;
  onStart(
    text: string,
    mentions: readonly Mention[],
    choice: ModelChoice | undefined,
  ): Promise<boolean>;
}) {
  const { t } = useLingui();
  const [choice, setChoice] = useState<ModelChoice>();
  const [draft, setDraft] = useState<{ text: string }>();
  const [focus] = useState({});
  const models = useModels(choice ?? {});
  const examples = [
    t`What fatigue models are used for bonded joints, and how were they validated?`,
    t`Collect the reported conductivities of sulfide electrolytes in a table.`,
    t`Fit a trend to data/sst_monthly.csv and report it with an uncertainty.`,
  ];
  const section = t`Draft a section from my claims and notes, have it reviewed twice, and show me both.`;
  return (
    <section className="session" aria-label={t`New session`}>
      <div className="ag-start">
        <div className="col">
          <h1>
            <Trans>What do you want to find out?</Trans>
          </h1>
          <p className="muted">
            <Trans>The agent asks before it adds, changes or runs anything.</Trans>
          </p>
          <Composer
            place="start"
            grounded={onlyMySources}
            {...(onlyMySources ? {} : { label: t`Ask the agent` })}
            naming
            model={{ models, onChoose: setChoice }}
            draft={draft}
            focus={focus}
            onSend={(text, mentions) => onStart(text, mentions, choice)}
          />
          <h2 className="ag-h">
            <Trans>For example</Trans>
          </h2>
          <ul className="ag-examples">
            {examples.map((text) => (
              <li key={text}>
                <button className="ag-example" type="button" onClick={() => setDraft({ text })}>
                  {text}
                </button>
              </li>
            ))}
          </ul>
          <h2 className="ag-h">
            <Trans>Or begin with</Trans>
          </h2>
          <ul className="ag-ways">
            <li>
              <a className="ag-way" href={HREF.library}>
                <Icon name="library" />
                <span>
                  <b>
                    <Trans>Add your references</Trans>
                  </b>
                  <span className="meta">
                    <Trans>A .bib file or a folder of PDFs</Trans>
                  </span>
                </span>
              </a>
            </li>
            <li>
              <a className="ag-way" href={HREF.discover}>
                <Icon name="compass" />
                <span>
                  <b>
                    <Trans>Search the literature</Trans>
                  </b>
                  <span className="meta">
                    <Trans>Find works and decide which matter</Trans>
                  </span>
                </span>
              </a>
            </li>
            <li>
              <a className="ag-way" href={HREF.notebook}>
                <Icon name="bar-chart" />
                <span>
                  <b>
                    <Trans>Analyse data</Trans>
                  </b>
                  <span className="meta">
                    <Trans>A script or a notebook</Trans>
                  </span>
                </span>
              </a>
            </li>
            <li>
              <a
                className="ag-way"
                href={HREF.agent}
                onClick={(event) => {
                  event.preventDefault();
                  setDraft({ text: section });
                }}
              >
                <Icon name="file-code" />
                <span>
                  <b>
                    <Trans>Write a section</Trans>
                  </b>
                  <span className="meta">
                    <Trans>Drafted, reviewed twice, then you decide</Trans>
                  </span>
                </span>
              </a>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
