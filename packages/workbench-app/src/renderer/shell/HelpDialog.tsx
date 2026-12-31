// biome-ignore-all lint/a11y/noNoninteractiveTabindex: a region that scrolls must be reachable by keyboard
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useEffect, useState } from "react";
import { useBridge } from "../bridge/bridge";
import { openPage } from "../bridge/native";
import { WEB_SITE } from "../product";
import { useRoute } from "../route";
import { useAgentModel } from "../ui/AgentModel";
import { Icon } from "../ui/Icon";
import { Modal } from "../ui/Modal";
import { menuCommands } from "../ui/menu-commands";
import { keysSaid } from "../ui/own-keys";
import { useOnline } from "../ui/useOnline";
import { guideOf, type KeyGroup, keysOf } from "./help-keys";

/** The keys of a row as the mockup writes them. */
function Keys({ keys }: { keys: string }) {
  const { t } = useLingui();
  return (
    <dd>
      {keys.split("  ").map((key, at) => (
        <Fragment key={key}>
          {at > 0 && " "}
          {key === "or" ? t`or` : <kbd>{keysSaid(key)}</kbd>}
        </Fragment>
      ))}
    </dd>
  );
}

/**
 * Help (docs/design/mockups/help.js): the guide of the place on screen, and every command of it with its keys. The keys of
 * a notebook are JupyterLab's own (ADR-0064).
 */
function HelpDialog({ onClose, welcome }: { onClose(): void; welcome: boolean }) {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const at = useRoute();
  const online = useOnline();
  const agent = useAgentModel();
  const [query, setQuery] = useState("");
  // Welcome has no address of its own in the list of places.
  const route = welcome ? "start" : at;
  const guide = guideOf(route);
  const wanted = query.trim().toLowerCase();
  // What the menus of the place offer, besides what has its keys above.
  const [here] = useState(() => menuCommands(agent));
  const keyed = keysOf(route);
  const said = new Set(keyed.flatMap(([, rows]) => rows.map(([what]) => what)));
  const offered = here.filter(({ name, checked }) => checked === undefined && !said.has(name));
  const groups: KeyGroup[] = [
    ...keyed.slice(0, -1),
    ...(offered.length === 0
      ? []
      : ([
          [t`What you can do here`, offered.map(({ name, keys = "" }) => [name, keys] as const)],
        ] satisfies KeyGroup[])),
    ...keyed.slice(-1),
  ];
  const shown = groups
    .map(
      ([name, rows]) =>
        [
          name,
          rows.filter(([what, keys]) => `${what} ${keysSaid(keys)}`.toLowerCase().includes(wanted)),
        ] as const,
    )
    .filter(([, rows]) => rows.length > 0);
  const page = (address: string, name: string) => (
    <button
      className="btn btn-sm"
      type="button"
      aria-disabled={!online || undefined}
      title={online ? t`Opens in your browser` : t`There is no network`}
      onClick={() =>
        online && openPage(bridge, `${WEB_SITE}${i18n.locale === "es" ? "/es" : ""}${address}`)
      }
    >
      {name}
      <Icon name="external" size="sm" />
    </button>
  );
  return (
    <Modal title={t`Help`} className="help-dialog" onCancel={onClose}>
      <div className="help-guides">
        {page(`/help/${guide.page}`, guide.name)}
        {page("/tutorials", t`Tutorials`)}
        {page("/help", t`All the help`)}
      </div>
      {!online && (
        <p className="dialog-note">
          <Trans>The guides are on the web, and there is no network.</Trans>
        </p>
      )}
      {route === "notebook" && (
        <p className="dialog-note">
          <Trans>
            The keys of JupyterLab. Those of one letter work when you are not writing in a cell:
            press Esc first.
          </Trans>
        </p>
      )}
      <div className="field dialog-field">
        <Icon name="search" />
        <label className="sr-only" htmlFor="keys-q">
          <Trans>Find a command</Trans>
        </label>
        <input
          className="input"
          id="keys-q"
          type="search"
          data-autofocus
          placeholder={t`Find a command`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <p className="dialog-note">
        <Trans>
          <kbd>{keysSaid("Ctrl+Shift+P")}</kbd> does any of them by its name, from any place.
        </Trans>
      </p>
      <section className="help-keys" tabIndex={0} aria-label={t`Commands and keys`}>
        <div className="help-cols">
          {shown.map(([name, rows]) => (
            <section key={name}>
              <h3 className="section-label">{name}</h3>
              <dl>
                {rows.map(([what, keys]) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    {keys !== "" && <Keys keys={keys} />}
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        {shown.length === 0 && (
          <p className="meta">
            <Trans>No command matches.</Trans>
          </p>
        )}
      </section>
    </Modal>
  );
}

/** The help of every screen: F1, its button of the title bar and the menus that ask for it open it. */
export function Help({ welcome }: { welcome: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F1") return;
      // Before the editor of text, whose F1 is its own list of commands.
      event.preventDefault();
      event.stopPropagation();
      show();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("kinquiria-help", show);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("kinquiria-help", show);
    };
  }, []);
  return open ? <HelpDialog welcome={welcome} onClose={() => setOpen(false)} /> : null;
}
