// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { messageOf, useBridge } from "../../bridge/bridge";
import { useOnline } from "../../ui/useOnline";
import {
  canFetch,
  EnvironmentNotice,
  MakingEnvironment,
  MakingProblem,
  type useEnvironments,
} from "./making";

/**
 * A project that brings the environment its results were made in, on a computer that does not have it (ADR-0061,
 * notebook-first-use.html#carried): the same versions are installed when the person says so, or they choose the packages.
 */
export function CarriedEnvironment({
  status,
  onNotNow,
  onChoose,
}: {
  status: ReturnType<typeof useEnvironments>;
  onNotNow(): void;
  onChoose(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const online = useOnline();
  const id = useId();
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const { carried, carriedProblem, creating, pixi, platform = "" } = status.data ?? {};
  const fetching = canFetch(pixi);
  const name = carried?.name ?? "";

  const ask = async (request: () => Promise<unknown>) => {
    setWorking(true);
    setFailure(undefined);
    try {
      await request();
    } catch (error) {
      const words = messageOf(error);
      setFailure(/cancelled/i.test(words) ? undefined : words);
    } finally {
      setWorking(false);
      status.reload();
    }
  };

  if (working || creating !== undefined)
    return <MakingEnvironment name={name} creating={creating} />;
  const systems = (carried?.platforms ?? []).join(", ");
  return (
    <section className="dialog is-inline first-env" role="group" aria-labelledby={`${id}-title`}>
      <h2 className="dialog-title" id={`${id}-title`}>
        <Trans>This project brings its environment</Trans>
      </h2>
      <p className="dialog-note">
        {carried === undefined ? (
          <Trans>It cannot be made on this computer.</Trans>
        ) : (
          <>
            {carried.exact ? (
              <Trans>
                <b>{name}</b> was made on another computer. The same versions are installed on this
                one:{" "}
                <Plural
                  value={carried.total ?? 0}
                  one="# package with everything it needs."
                  other="# packages with everything they need."
                />
              </Trans>
            ) : (
              <Trans>
                <b>{name}</b> was made for {systems}, and this computer is {platform}. The same
                packages are installed, with the nearest versions.
              </Trans>
            )}{" "}
            <Trans>Nothing is downloaded until you press Create.</Trans>
          </>
        )}
      </p>
      {carried !== undefined && (
        <ul className="dialog-list" aria-label={t`Packages to install`}>
          {carried.packages.map((pkg) => (
            <li key={pkg}>
              <span className="grow">{pkg}</span>
            </li>
          ))}
        </ul>
      )}
      {carried?.another === true && (
        <EnvironmentNotice
          look="is-warn"
          role="status"
          title={t`This computer has another ${name}`}
        >
          <p>
            <Trans>
              Its versions are not those of the project, so a result may not come out the same. It
              is left as it is.
            </Trans>
          </p>
          <div className="card-actions">
            <button
              className="btn btn-sm"
              type="button"
              onClick={() => void ask(() => bridge.request("environments.setDefault", { name }))}
            >
              <Trans>Use that one</Trans>
            </button>
          </div>
        </EnvironmentNotice>
      )}
      {carried === undefined ? (
        <EnvironmentNotice
          look="is-warn"
          role="status"
          title={
            carriedProblem === "elsewhere"
              ? t`Not only from conda-forge`
              : t`Its files cannot be read`
          }
        >
          <p>
            {carriedProblem === "elsewhere" ? (
              <Trans>
                What a project brings is not installed from other places. Choose the packages
                yourself.
              </Trans>
            ) : (
              <Trans>They are damaged or not complete. Choose the packages yourself.</Trans>
            )}
          </p>
        </EnvironmentNotice>
      ) : (
        <MakingProblem online={online} failure={failure} pixi={pixi} />
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onNotNow}>
          <Trans>Not now</Trans>
        </button>
        <button
          className={`btn${carried === undefined ? " btn-primary" : ""}`}
          type="button"
          onClick={onChoose}
        >
          <Trans>Choose the packages</Trans>
        </button>
        {carried !== undefined && (
          <button
            className="btn btn-primary"
            type="button"
            disabled={!online || (pixi?.found !== true && !fetching)}
            onClick={() =>
              void ask(() =>
                bridge.request("environments.restore", fetching ? { fetchPixi: true } : {}),
              )
            }
          >
            {fetching ? t`Download pixi and create` : t`Create`}
          </button>
        )}
      </div>
    </section>
  );
}
