// biome-ignore-all lint/a11y: the mockup draws the list with ARIA roles on generic elements, and the parity gate pins that markup

import { Trans, useLingui } from "@lingui/react/macro";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useEvent, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { size } from "../../ui/file-size";
import { Icon } from "../../ui/Icon";
import { useDockDefault } from "../../ui/panels";
import { rowTo } from "../../ui/roving";
import { Tabs } from "../../ui/Tabs";
import { takeWanted } from "../../ui/wanted-package";
import { PlaceAgent } from "../agent/PlaceAgent";
import { runtime, runtimeOf, shortVersion } from "../notebook/language";
import { EnvironmentForm } from "./EnvironmentForm";
import { EnvironmentPage } from "./EnvironmentPage";
import { PackageSuggestions, usePackageSuggestions } from "./PackageSuggestions";

/** The environments code runs in, inside Analysis (environments.html): the list in the side panel, and the chosen one in the middle. */
export function EnvironmentsShell() {
  useDockDefault(380);
  const { t } = useLingui();
  const status = useRequest("environments.status", {});
  const { reload } = status;
  useEvent("environments.changed", () => reload());
  // Made or changed by another program meanwhile: coming back to the window looks again.
  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);
  // A new environment is being made: its form takes the middle.
  const [making, setMaking] = useState(false);
  const [wanted] = useState(takeWanted);
  const [picked, setPicked] = useState<string>();
  const list = useRef<HTMLUListElement>(null);
  const suggested = usePackageSuggestions();
  const reviews = suggested.cards.length > 0;
  // What waits for the person is shown first, until they choose.
  const [panel, setPanel] = useState<"agent" | "review">();
  const shown = reviews ? (panel ?? "review") : "agent";
  const environments = status.data?.environments ?? [];
  const chosen =
    environments.find((env) => env.name === picked) ??
    environments.find((env) => env.isDefault) ??
    environments[0];
  // The sizes are counted apart: an answer without them is followed by one with them.
  const counted = environments.every((env) => !env.ready || env.sizeBytes !== undefined);
  const total = size(environments.reduce((sum, env) => sum + (env.sizeBytes ?? 0), 0));
  const choose = (name: string) => {
    setMaking(false);
    setPicked(name);
  };
  const onKeyDown = (event: KeyboardEvent, at: number) => {
    const pressed = event.key === "Enter" || event.key === " ";
    const row = pressed ? at : rowTo(event.key, at, environments.length);
    const to = row === undefined ? undefined : environments[row];
    if (row === undefined || to === undefined) return;
    event.preventDefault();
    choose(to.name);
    (list.current?.children[row] as HTMLElement | undefined)?.focus();
  };
  // The environment that is being made is in the list already: its place shows how far it is, as the form does.
  const unfinished = chosen?.ready === false && status.data?.creating?.name === chosen.name;
  const showForm = making || unfinished || (status.data !== undefined && environments.length === 0);
  const name = chosen?.name ?? "";
  const base = environments.find((env) => env.isDefault)?.name;
  return (
    <>
      <aside className="sidepanel" aria-label={t`Environments side panel`}>
        <div className="panel-head">
          <a
            className="btn btn-ghost btn-icon btn-sm"
            href={HREF.notebook}
            aria-label={t`Back to Analysis`}
            title={t`Back to Analysis`}
          >
            <Icon name="arrow-left" />
          </a>
          <h2 className="panel-title">
            <Trans>Environments</Trans>
          </h2>
          <button
            className="btn btn-ghost btn-icon btn-sm"
            type="button"
            aria-label={t`New environment`}
            title={t`New environment`}
            onClick={() => setMaking(true)}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div className="panel-body">
          <ul className="env-list" role="listbox" aria-label={t`Environments`} ref={list}>
            {environments.map((env, at) => {
              const runs = runtimeOf(env);
              const version = runtime(
                runs.language,
                runs.version === undefined ? undefined : shortVersion(runs.version),
              );
              return (
                <li
                  key={env.name}
                  className="env-row"
                  role="option"
                  aria-selected={env.name === chosen?.name}
                  tabIndex={env.name === chosen?.name ? 0 : -1}
                  onClick={() => choose(env.name)}
                  onKeyDown={(event) => onKeyDown(event, at)}
                >
                  <span className="env-main">
                    <span className="env-name">{env.name}</span>
                    <span className="env-desc">
                      {[
                        version,
                        ...(!env.ready
                          ? [t`not finished`]
                          : env.sizeBytes === undefined
                            ? []
                            : [size(env.sizeBytes)]),
                      ].join(", ")}
                    </span>
                  </span>
                  {env.isDefault && (
                    <span className="meta">
                      <Trans>default</Trans>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="env-foot meta">
            {environments.length === 0
              ? t`There is no environment yet.`
              : counted
                ? t`${total} in the application’s folder, shared by all your projects.`
                : t`In the application’s folder, shared by all your projects.`}
          </p>
        </div>
      </aside>
      <main
        className="main an-main"
        aria-label={
          chosen !== undefined
            ? t`Environment ${name}`
            : showForm
              ? t`New environment`
              : t`Environments`
        }
      >
        {showForm ? (
          <div className="env-scroll">
            <div className="first-env-screen">
              <EnvironmentForm
                title={t`New environment`}
                note={t`Notebooks stay in the default environment until you choose another. Nothing is downloaded until you press Create.`}
                initialName={base === undefined ? "default" : `${base}-2`}
                initialMakeDefault={base === undefined}
                cancelLabel={t`Cancel`}
                onCancel={() => setMaking(false)}
                onCreated={(created) => {
                  reload();
                  choose(created);
                }}
              />
            </div>
          </div>
        ) : chosen === undefined ? (
          <p className="empty">{status.error ?? t`Loading…`}</p>
        ) : (
          <EnvironmentPage
            key={chosen.name}
            env={chosen}
            wanted={wanted}
            onNew={() => setMaking(true)}
            onChanged={reload}
          />
        )}
      </main>
      <aside className="dock an-dock" aria-label={t`Dock`}>
        <Tabs<"agent" | "review">
          prefix="dock"
          label={t`Dock panels`}
          tabs={[
            { id: "agent", label: t`Agent`, icon: "sparkle" },
            ...(reviews
              ? [
                  {
                    id: "review" as const,
                    label: t`Review`,
                    icon: "list-checks" as const,
                    ...(suggested.waiting > 0 ? { count: suggested.waiting } : {}),
                  },
                ]
              : []),
          ]}
          selected={shown}
          onSelect={setPanel}
        />
        {reviews && (
          <div
            className="dock-body"
            role="tabpanel"
            id="panel-dock-review"
            aria-labelledby="tab-dock-review"
            hidden={shown !== "review"}
          >
            <PackageSuggestions {...suggested} />
          </div>
        )}
        <div
          className="dock-body"
          role="tabpanel"
          id="panel-dock-agent"
          aria-labelledby="tab-dock-agent"
          hidden={shown !== "agent"}
        >
          {chosen !== undefined && (
            <PlaceAgent
              key={name}
              placeholder={t`Ask about this environment`}
              about={t`The environment ${name}`}
              subject={`About the environment ${name}`}
            />
          )}
        </div>
      </aside>
    </>
  );
}
