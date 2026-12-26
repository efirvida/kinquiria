// biome-ignore-all lint/a11y/useSemanticElements: the mockup draws the dialog as a section with role="group"
import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { useOnline } from "../../ui/useOnline";
import { languageName } from "../notebook/language";
import { usePackageSearch } from "./usePackageSearch";

/** The version of each language an environment is made with. */
const VERSIONS = { python: "3.12", "r-base": "4.4" } as const;
/** Julia's kernel is not on conda-forge, the only place packages are taken from (ADR-0061). */
type Language = "python" | "r";
/** The kernel of a language, always installed. */
const KERNELS: Readonly<Record<Language, string>> = { python: "ipykernel", r: "r-irkernel" };

/**
 * The form that makes an environment (ADR-0048, ADR-0061; notebook-first-use.html and environments.html#new): the person names it and
 * chooses the packages; nothing is downloaded until they press Create, and pixi makes it in the application's own folder. The two places
 * differ in their words and in the way out, which come as props.
 */
export function EnvironmentForm({
  title,
  note,
  initialName,
  initialMakeDefault = true,
  cancelLabel,
  onCancel,
  onCreated,
}: {
  title: string;
  note: string;
  initialName: string;
  initialMakeDefault?: boolean;
  cancelLabel: string;
  onCancel(): void;
  onCreated?(name: string): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const online = useOnline();
  const status = useRequest("environments.status", {});
  const [language, setLanguage] = useState<Language>("python");
  const offers = {
    python: [
      { name: "python", label: `python ${VERSIONS.python}`, use: "", checked: true },
      { name: "pandas", label: "pandas", use: t`tables`, checked: true },
      { name: "matplotlib", label: "matplotlib", use: t`plots`, checked: true },
      { name: "numpy", label: "numpy", use: t`arrays`, checked: false },
      { name: "scipy", label: "scipy", use: t`science and statistics`, checked: false },
    ],
    r: [
      { name: "r-base", label: `r-base ${VERSIONS["r-base"]}`, use: "", checked: true },
      { name: "r-tidyverse", label: "r-tidyverse", use: t`tables and plots`, checked: true },
      { name: "r-lme4", label: "r-lme4", use: t`mixed models`, checked: false },
    ],
  };
  const offered = offers[language];
  const [name, setName] = useState(initialName);
  const [picked, setPicked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      Object.values(offers).flatMap((all) => all.map((pkg) => [pkg.name, pkg.checked])),
    ),
  );
  /** The packages the person looked for and added, after the offered ones. */
  const [added, setAdded] = useState<readonly string[]>([]);
  const [typed, setTyped] = useState("");
  const search = usePackageSearch(typed, undefined);
  const [makeDefault, setMakeDefault] = useState(initialMakeDefault);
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
  const rows = [
    ...offered,
    ...added.map((pkg) => ({ name: pkg, label: pkg, use: "", checked: true })),
  ];
  const add = (pkg: string) => {
    const wanted = pkg.trim().toLowerCase();
    if (wanted === "") return;
    if (!rows.some((row) => row.name === wanted) && wanted !== KERNELS[language])
      setAdded([...added, wanted]);
    setPicked((all) => ({ ...all, [wanted]: true }));
    setTyped("");
  };
  /** A name of the list that was chosen, or what is written when Enter is pressed. */
  const type = (text: string) => {
    if (search.found?.packages.some((pkg) => pkg.name === text) === true && text !== typed)
      add(text);
    else setTyped(text);
  };

  const create = async () => {
    setWorking(true);
    setFailure(undefined);
    try {
      await bridge.request("environments.create", {
        name,
        packages: rows
          .filter((pkg) => picked[pkg.name] === true)
          .map(({ name }) =>
            name === "python" || name === "r-base" ? `${name}=${VERSIONS[name]}` : name,
          ),
        makeDefault,
        language,
      });
      onCreated?.(name);
    } catch (error) {
      // Cancelled by the person: the form is there again, with what they had chosen.
      const words = messageOf(error);
      setFailure(/cancelled/i.test(words) ? undefined : words);
    } finally {
      setWorking(false);
      reload();
    }
  };

  // An installation goes on when the person leaves and comes back: the place shows it, whoever asked for it.
  if (working || creating !== undefined) {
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
  return (
    <section className="dialog is-inline first-env" role="group" aria-labelledby={`${id}-title`}>
      <h2 className="dialog-title" id={`${id}-title`}>
        {title}
      </h2>
      <p className="dialog-note">{note}</p>
      <div className="env-two">
        <div className="dialog-field">
          <label className="field-label" htmlFor={`${id}-name`}>
            <Trans>Name</Trans>
          </label>
          <input
            className="input"
            id={`${id}-name`}
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="dialog-field">
          <span className="field-label" id={`${id}-language`}>
            <Trans>Language</Trans>
          </span>
          <div className="seg" role="group" aria-labelledby={`${id}-language`}>
            {(["python", "r"] as const).map((one) => (
              <button
                key={one}
                type="button"
                aria-pressed={one === language}
                onClick={() => setLanguage(one)}
              >
                {languageName(one)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <ul className="dialog-list" aria-label={t`Packages to install`}>
        <li>
          <label>
            <input type="checkbox" checked disabled />
            <span className="grow">
              {KERNELS[language]}{" "}
              <span className="muted">
                <Trans>needed to run cells</Trans>
              </span>
            </span>
          </label>
        </li>
        {rows.map((pkg) => (
          <li key={pkg.name}>
            <label>
              <input
                type="checkbox"
                checked={picked[pkg.name] === true}
                onChange={(event) =>
                  setPicked((all) => ({ ...all, [pkg.name]: event.target.checked }))
                }
              />
              <span className="grow">
                {pkg.label}
                {pkg.use !== "" && (
                  <>
                    {" "}
                    <span className="muted">{pkg.use}</span>
                  </>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="field dialog-field">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          placeholder={t`Add a package`}
          aria-label={t`Add a package`}
          list={`${id}-found`}
          value={typed}
          onChange={(event) => type(event.target.value)}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            add(typed);
          }}
        />
        <datalist id={`${id}-found`}>
          {(search.found?.packages ?? []).map((pkg) => (
            <option key={pkg.name} value={pkg.name}>
              {pkg.summary}
            </option>
          ))}
        </datalist>
      </div>
      <label className="dialog-field env-default">
        <input
          type="checkbox"
          checked={makeDefault}
          onChange={(event) => setMakeDefault(event.target.checked)}
        />{" "}
        <Trans>Use it by default in this project</Trans>
      </label>
      <details className="ref-fold">
        <summary>
          <Icon name="chevron-right" size="sm" className="twisty" />
          <span className="label">
            <Trans>Details</Trans>
          </span>
          <span className="meta">
            <Trans>where it is kept</Trans>
          </span>
        </summary>
        <p className="ref-line">
          <Trans>
            It is made with pixi, from conda-forge, in the application’s own folder. No
            administrator rights are needed. The size is known once the versions are chosen.
          </Trans>
        </p>
      </details>
      {!online ? (
        <FormNotice look="is-warn" title={t`There is no network`}>
          <Trans>
            Packages have to be downloaded. Your choices stay here until the network is back.
          </Trans>
        </FormNotice>
      ) : failure !== undefined ? (
        <FormNotice look="is-error" title={t`The environment was not made`}>
          {failure}
        </FormNotice>
      ) : (
        pixi?.found === false && (
          <FormNotice look="is-warn" title={t`pixi is not on this computer`}>
            <Trans>
              Environments are made with pixi. Install it and come back to this window: it is looked
              for again.
            </Trans>
          </FormNotice>
        )
      )}
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          className="btn btn-primary"
          type="button"
          disabled={!online || pixi?.found !== true || name.trim() === ""}
          onClick={() => void create()}
        >
          <Trans>Create</Trans>
        </button>
      </div>
    </section>
  );
}

function FormNotice({
  look,
  title,
  children,
}: {
  look: "is-warn" | "is-error";
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`notice ${look}`} role="alert">
      <Icon name="alert" />
      <div className="conflict-body">
        <h3 className="conflict-title">{title}</h3>
        <p>{children}</p>
      </div>
    </div>
  );
}
