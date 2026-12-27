// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useEffect, useId } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";

/** The environments of this computer, read again when one changes and when the person comes back, who may have installed pixi. */
export function useEnvironments() {
  const bridge = useBridge();
  const status = useRequest("environments.status", {});
  const { reload } = status;
  useEvent("environments.changed", () => reload());
  useEffect(() => {
    const again = () => {
      bridge.request("environments.check", {}).then(
        () => reload(),
        () => undefined,
      );
    };
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [bridge, reload]);
  return status;
}

type Creating = NonNullable<ReturnType<typeof useEnvironments>["data"]>["creating"];

/** An environment that is being made: how far it is, and the way to stop it. */
export function MakingEnvironment({
  name,
  creating,
}: {
  name: string;
  creating: Creating | undefined;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const id = useId();
  const making = creating?.name ?? name;
  const last = creating?.lines.at(-1);
  return (
    <section className="dialog is-inline first-env" role="group" aria-labelledby={`${id}-title`}>
      <h2 className="dialog-title" id={`${id}-title`}>
        <Trans>Creating {making}</Trans>
      </h2>
      <div className="env-prog">
        <span className="meta" role="status">
          {creating?.phase === "installing"
            ? t`Downloading and installing the packages`
            : creating?.phase === "finishing"
              ? t`Almost done`
              : t`Choosing the versions`}
        </span>
      </div>
      <p className="meta">
        {last !== undefined && last !== "" && <>{/[.!?…]$/.test(last) ? last : `${last}.`} </>}
        <Trans>You can go on working.</Trans>
      </p>
      <div className="dialog-actions">
        <button
          className="btn"
          type="button"
          onClick={() => void bridge.request("environments.cancel", {}).catch(() => undefined)}
        >
          <Trans>Cancel</Trans>
        </button>
      </div>
    </section>
  );
}

/** Why an environment cannot be made now, or was not. */
export function MakingProblem({
  online,
  failure,
  pixi,
}: {
  online: boolean;
  failure: string | undefined;
  pixi: boolean;
}) {
  const { t } = useLingui();
  if (!online)
    return (
      <EnvironmentNotice look="is-warn" title={t`There is no network`}>
        <p>
          <Trans>
            Packages have to be downloaded. Your choices stay here until the network is back.
          </Trans>
        </p>
      </EnvironmentNotice>
    );
  if (failure !== undefined)
    return (
      <EnvironmentNotice look="is-error" title={t`The environment was not made`}>
        <p>{failure}</p>
      </EnvironmentNotice>
    );
  if (pixi) return null;
  return (
    <EnvironmentNotice look="is-warn" title={t`pixi is not on this computer`}>
      <p>
        <Trans>
          Environments are made with pixi. Install it and come back to this window: it is looked for
          again.
        </Trans>
      </p>
    </EnvironmentNotice>
  );
}

export function EnvironmentNotice({
  look,
  title,
  role = "alert",
  children,
}: {
  look: "is-warn" | "is-error";
  title: string;
  role?: "alert" | "status";
  children: ReactNode;
}) {
  return (
    <div className={`notice ${look}`} role={role}>
      <Icon name="alert" />
      <div className="conflict-body">
        <h3 className="conflict-title">{title}</h3>
        {children}
      </div>
    </div>
  );
}
