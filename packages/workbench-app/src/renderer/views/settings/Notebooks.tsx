import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { useBridge, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { SetupItem } from "../../setup/SetupItem";
import { useSetup } from "../../setup/useSetup";
import { runtime, runtimeOf } from "../notebook/language";
import {
  Advanced,
  Block,
  PageHead,
  Say,
  Subject,
  SwitchSetting,
  TextSetting,
  TimeSetting,
} from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

/** The environments of the project, and the way to the page that changes them. */
function Environments() {
  const { t } = useLingui();
  const { data } = useRequest("environments.status", {});
  const all = data?.environments ?? [];
  const main = all.find(({ isDefault }) => isDefault);
  const packages = useRequest("environments.packages", main?.ready ? { name: main.name } : null);
  const { name = "" } = main ?? {};
  const runs = main === undefined ? undefined : runtimeOf(main);
  const count = packages.data?.packages.length;
  const facts = [
    ...(runs?.version === undefined ? [] : [runtime(runs.language, runs.version)]),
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

/** Where the packages come from when conda-forge cannot be reached from the person's network. */
function Mirror() {
  const { t } = useLingui();
  const bridge = useBridge();
  const { all } = useSettings();
  const { busy, problem, run } = useWork();
  const [said, setSaid] = useState<{ text: string; bad: boolean }>();
  const used = all["packages.mirror"]?.value;
  const test = (address: string) => {
    setSaid(undefined);
    void run(async () => {
      const { works, reached } = await bridge.request("environments.mirror.test", { address });
      setSaid({
        bad: !works,
        text: works
          ? t`It answers, and it has the packages of conda-forge.`
          : reached
            ? t`It answers, but it does not have the packages of conda-forge. Check the address.`
            : t`It does not answer. Check the address.`,
      });
    });
  };
  return (
    <Advanced page="notebooks" hint={t`A mirror for the packages`}>
      <Subject
        id="mirror"
        label={t`Mirror for the packages`}
        hint={used === "" || used === undefined ? t`not used` : String(used)}
      >
        <p className="meta">
          <Trans>
            For a network that blocks conda-forge. The packages of your environments then come from
            the address you write, in all your projects.
          </Trans>
        </p>
        <div className="card rows">
          <TextSetting
            name="packages.mirror"
            id="mirror-url"
            type="url"
            label={t`Address of the mirror`}
            note={<Trans>Empty: packages come from conda-forge.</Trans>}
            placeholder="https://mirror.example.org/conda"
            refusal={t`The address of a mirror is a web address with no password in it. It was not saved.`}
            below={
              <Say bad={problem !== undefined || said?.bad === true}>{problem ?? said?.text}</Say>
            }
            after={(address) => (
              <button
                className="btn btn-sm"
                type="button"
                disabled={busy || address === ""}
                title={address === "" ? t`Write the address first` : undefined}
                onClick={() => test(address)}
              >
                <Trans>Test</Trans>
              </button>
            )}
          />
        </div>
      </Subject>
    </Advanced>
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
      <Block id="computers" title={t`Other computers`}>
        <ul className="rows card" aria-label={t`Other computers`}>
          <li>
            <div className="grow">
              <p className="row-title">
                <Trans>Workstations, clusters and Google Colab</Trans>
              </p>
              <p className="meta">
                <Trans>
                  For jobs that need more than this computer. The first two are reached with ssh,
                  and Colab with your Google account.
                </Trans>
              </p>
            </div>
            <div className="acts">
              <a className="btn btn-sm" href={HREF.computers}>
                <Trans>Manage computers</Trans>
              </a>
            </div>
          </li>
        </ul>
        <div className="card rows">
          <SwitchSetting
            name="computers.stay"
            label={t`Keep this project on this computer`}
            note={
              <Trans>
                For data that may not leave it. No job, file or cell goes to another computer; what
                is there already can be read and copied here. What the agent reads still goes to its
                model.
              </Trans>
            }
          />
        </div>
      </Block>
      <Block id="proofs" title={t`Proofs`}>
        <ul className="rows card" aria-label={t`Proofs`}>
          {on !== undefined && <SetupItem id="lean" title="Lean" on={on} setup={setup} />}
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
      <Mirror />
    </>
  );
}
