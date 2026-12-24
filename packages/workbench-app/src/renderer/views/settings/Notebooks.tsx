import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { SetupItem } from "../setup/SetupItem";
import { useSetup } from "../setup/useSetup";
import { Block, PageHead, TimeSetting } from "./page";
import { useSettings } from "./shared";

/** The environments of the project, and the way to the page that changes them. */
function Environments() {
  const { t } = useLingui();
  const { data } = useRequest("environments.status", {});
  const all = data?.environments ?? [];
  const main = all.find(({ isDefault }) => isDefault);
  const packages = useRequest("environments.packages", main?.ready ? { name: main.name } : null);
  const { name = "", pythonVersion } = main ?? {};
  const count = packages.data?.packages.length;
  const facts = [
    ...(pythonVersion === undefined ? [] : [`Python ${pythonVersion}`]),
    ...(count === undefined
      ? []
      : [t`${plural(count, { one: "# package", other: "# packages" })}`]),
  ].join(", ");
  if (data === undefined) return null;
  return (
    <li>
      <div className="grow">
        <p className="row-title">
          {plural(all.length, {
            0: "No environments in this project",
            one: "# environment in this project",
            other: "# environments in this project",
          })}
        </p>
        <p className="meta">
          {main === undefined ? (
            <Trans>Notebooks need one to run.</Trans>
          ) : facts === "" ? (
            <Trans>{name} is the one new notebooks use.</Trans>
          ) : (
            <Trans>
              {name} is the one new notebooks use: {facts}.
            </Trans>
          )}
        </p>
      </div>
      <div className="acts">
        <a className="btn btn-sm" href={HREF.environments}>
          <Trans>Manage environments</Trans>
        </a>
      </div>
    </li>
  );
}

/** Settings › Notebooks and environments (settings-notebooks.html). */
export function Notebooks() {
  const { t } = useLingui();
  const { closed } = useSettings();
  const setup = useSetup();
  const [refused, setRefused] = useState<string>();
  const on = setup.found.data;
  const limit = { errorId: "limit-error", onRefused: setRefused };
  return (
    <>
      <PageHead title={t`Notebooks and environments`}>
        <Trans>Where your code runs, and for how long.</Trans>
      </PageHead>
      <Block id="environments" title={t`Environments`}>
        <ul className="rows card" aria-label={t`Environments`}>
          {on !== undefined && <SetupItem id="pixi" title="pixi" on={on} setup={setup} />}
          {on?.pixi.found === true && !closed && <Environments />}
        </ul>
      </Block>
      <Block id="limits" title={t`Time limits`}>
        <div className="card rows">
          <TimeSetting
            {...limit}
            name="notebook.idleSeconds"
            label={t`Stop an idle kernel after`}
            note={
              <Trans>
                The notebook says so when it happens. Variables are lost; results stay. From 1 min
                to 6 h.
              </Trans>
            }
            unit="min"
            min={60}
            max={21_600}
            refusal={t`An idle kernel can wait from 1 to 360 min.`}
          />
          <TimeSetting
            {...limit}
            name="notebook.cellSeconds"
            label={t`Stop a cell after`}
            note={<Trans>What it had printed is kept. From 10 s to 24 h.</Trans>}
            unit="min"
            min={10}
            max={86_400}
            refusal={t`A cell can run from 1 to 1440 min here; write 10 s for ten seconds.`}
          />
        </div>
        {refused !== undefined && (
          <p className="error-line st is-error" id="limit-error" role="alert">
            {refused} <Trans>The value was not saved.</Trans>
          </p>
        )}
      </Block>
    </>
  );
}
