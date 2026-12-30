import { definitionsPlace } from "@kinquiria/formats";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useEvent } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import type { HostApi } from "../types";

/** What the document loads and this computer does not have, and what it uses and does not load (ADR-0114). */
export type BeforeBuild = Methods["manuscript.lacks"]["result"];

/**
 * Asked when a file of the manuscript is opened, each time it is saved or a file of the project changes (a text that is
 * pasted may bring a package), and when the person comes back from the terminal where they install one.
 */
export function useBeforeBuild(
  host: HostApi,
  path: string,
  revision: string,
): BeforeBuild | undefined {
  const [held, setHeld] = useState<{ path: string; answer: BeforeBuild }>();
  const [again, setAgain] = useState(0);
  const ask = useCallback(() => setAgain((n) => n + 1), []);
  useEvent("files.changed", ask);
  const lacking = held?.path === path && held.answer.files.length > 0;
  useEffect(() => {
    if (!lacking) return;
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, [lacking, ask]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revision` and `again` are what make the answer stale.
  useEffect(() => {
    let live = true;
    host.request("manuscript.lacks", { path }).then(
      (answer) => live && setHeld({ path, answer }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, path, revision, again]);
  return held?.path === path ? held.answer : undefined;
}

const NAMED = 4;
/** The packages by name, without the end of their file; those that do not fit are counted. */
function Names({ names }: { names: readonly string[] }) {
  const more = names.length - NAMED;
  return (
    <>
      <b>{names.slice(0, NAMED).join(", ")}</b>
      {more > 0 && (
        <>
          {" "}
          <Plural value={more} one="and # more" other="and # more" />
        </>
      )}
    </>
  );
}

function Notice({
  id,
  children,
  action,
}: {
  /** What it says, in one text: another thing to say is another notice. */
  id: string;
  children: ReactNode;
  action: ReactNode;
}) {
  const [hidden, setHidden] = useState<string>();
  if (hidden === id) return null;
  return (
    <div className="notice is-slim is-warn" role="status">
      <Icon name="alert" />
      <p>{children}</p>
      {action}
      <button className="btn btn-ghost btn-sm" type="button" onClick={() => setHidden(id)}>
        <Trans>Not now</Trans>
      </button>
    </div>
  );
}

/** Before any build: what would stop it (files-manuscript.html #lacks and #not-loaded). */
export function LacksNotice({
  before,
  text,
  onHow,
  onAdd,
}: {
  before: BeforeBuild;
  text: string;
  onHow(): void;
  /** Loads these packages in the preamble of the text. */
  onAdd(packages: readonly string[]): void;
}) {
  const { t } = useLingui();
  const names = before.files.map(({ file }) => file.replace(/\.(?:sty|cls)$/, ""));
  if (names.length > 0)
    return (
      <Notice
        id={names.join()}
        action={
          <button className="btn btn-sm" type="button" onClick={onHow}>
            <Trans>How to install</Trans>
          </button>
        }
      >
        {names.length === 1 ? (
          <Trans>
            The LaTeX of this computer does not have <Names names={names} />, which this document
            loads. Without it the build stops.
          </Trans>
        ) : (
          <Trans>
            The LaTeX of this computer does not have <Names names={names} />, which this document
            loads. Without them the build stops.
          </Trans>
        )}
      </Notice>
    );
  const packages = [...new Set(before.notLoaded.map((one) => one.package))];
  const [first] = before.notLoaded;
  if (first === undefined) return null;
  return (
    <Notice
      id={before.notLoaded.map(({ name }) => name).join()}
      action={
        <button
          className="btn btn-sm"
          type="button"
          {...(definitionsPlace(text) !== undefined
            ? { onClick: () => onAdd(packages) }
            : {
                "aria-disabled": true,
                title: t`The packages of this document are loaded in another file. The line goes there.`,
              })}
        >
          {packages.length === 1 ? t`Add the package` : t`Add the packages`}
        </button>
      }
    >
      {before.notLoaded.length === 1 ? (
        <Trans>
          <code>{first.name}</code> is of the package <Names names={packages} />, which this
          document does not load.
        </Trans>
      ) : (
        <Trans>
          <code>{first.name}</code> and others are of packages that this document does not load:{" "}
          <Names names={packages} />.
        </Trans>
      )}
    </Notice>
  );
}
