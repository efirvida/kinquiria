// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
import { useEffect, useId, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { unavailableBecause } from "../../ui/Unavailable";
import { suggestedName } from "./envname";

/** The packages offered, in the mockup's order: what is checked at first, and what is not. */
const OFFERED = [
  { name: "python", checked: true },
  { name: "pandas", checked: true },
  { name: "matplotlib", checked: true },
  { name: "numpy", checked: false },
  { name: "scipy", checked: false },
] as const;

/**
 * The create-environment screen (ADR-0048, ADR-0050; notebook-first-use.html): what a notebook shows when
 * there is no environment. The person names it and chooses the packages; nothing is downloaded until they
 * confirm, and pixi makes it in the app's data folder. The mockup's sample sizes and versions are not
 * drawn as facts: pixi chooses the versions, and the sizes are known only after it solves.
 */
export function FirstEnvironment({
  project,
  onNotNow,
}: {
  project: string | undefined;
  onNotNow(): void;
}) {
  const bridge = useBridge();
  const status = useRequest("environments.status", {});
  const [name, setName] = useState(() => suggestedName(project));
  const [picked, setPicked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(OFFERED.map((p) => [p.name, p.checked])),
  );
  const [makeDefault, setMakeDefault] = useState(true);
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const id = useId();
  const { reload } = status;

  // What pixi prints while it works, and a person who installed pixi in the meantime.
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

  const pixi = status.data?.pixi;
  const creating = status.data?.creating;
  const blocked =
    pixi === undefined
      ? "pixi is being looked for"
      : pixi.found
        ? undefined
        : (pixi.reason ?? "pixi was not found");

  const create = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      await bridge.request("environments.create", {
        name,
        packages: OFFERED.filter((p) => picked[p.name]).map((p) => p.name),
        makeDefault,
      });
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setWorking(false);
      reload();
    }
  };

  const last = creating?.lines.at(-1);
  return (
    <div className="nb-scroll">
      <div className="first-env-screen">
        <section
          className="dialog is-inline first-env"
          role="group"
          aria-labelledby={`${id}-title`}
        >
          <div className="dialog-head">
            <Icon name="box" size="lg" />
            <div>
              <h3 className="dialog-title" id={`${id}-title`}>
                Create an environment to run this notebook?
              </h3>
              <p className="dialog-note">
                This notebook has no environment yet. Choose the packages you need. Nothing is
                downloaded until you confirm.
              </p>
            </div>
          </div>
          <div className="dialog-field">
            <label className="field-label" htmlFor={`${id}-name`}>
              Environment name
            </label>
            <input
              className="input"
              id={`${id}-name`}
              type="text"
              value={name}
              disabled={working}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <ul className="dialog-list" aria-label="Packages to install">
            <li>
              <label>
                <input type="checkbox" checked disabled title="Needed to run cells" />
                <span className="grow">
                  ipykernel <span className="muted">· runs the cells</span>
                </span>
                <span className="muted">required</span>
              </label>
            </li>
            {OFFERED.map((pkg) => (
              <li key={pkg.name}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked[pkg.name] === true}
                    disabled={working}
                    onChange={(event) =>
                      setPicked((all) => ({ ...all, [pkg.name]: event.target.checked }))
                    }
                  />
                  <span className="grow">{pkg.name}</span>
                  <span className="muted">conda-forge</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="field dialog-field">
            <Icon name="search" />
            <input
              className="input"
              type="search"
              placeholder="Add a package from conda-forge"
              aria-label="Add a package from conda-forge"
              disabled
              aria-disabled="true"
              title={unavailableBecause("searching conda-forge is not built yet")}
            />
          </div>
          <label className="meta dialog-field">
            <input
              type="checkbox"
              checked={makeDefault}
              disabled={working}
              onChange={(event) => setMakeDefault(event.target.checked)}
            />{" "}
            Make this the default environment for this project
          </label>
          <dl className="sizes">
            <div>
              <dt>Download</dt>
              <dd
                className="tnum"
                title={unavailableBecause(
                  "the size is known only after pixi solves the environment",
                )}
              >
                Not estimated
              </dd>
            </div>
            <div>
              <dt>On disk</dt>
              <dd
                className="tnum"
                title={unavailableBecause(
                  "the size is known only after pixi solves the environment",
                )}
              >
                Not estimated
              </dd>
            </div>
          </dl>
          <p className="meta" role={failure === undefined ? "status" : "alert"}>
            {failure ??
              (working
                ? `${creating?.phase === "installing" ? "Installing" : "Preparing"}${last === undefined ? "…" : `: ${last}`}`
                : (blocked ?? ""))}
          </p>
          <p className="meta">
            Installs with pixi into the app data folder. No administrator rights needed. You can
            create more environments later; this one stays the default.
          </p>
          <div className="dialog-actions">
            <button className="btn" type="button" disabled={working} onClick={onNotNow}>
              Not now
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={working || blocked !== undefined}
              title={blocked === undefined ? undefined : blocked}
              onClick={() => void create()}
            >
              Create environment
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
