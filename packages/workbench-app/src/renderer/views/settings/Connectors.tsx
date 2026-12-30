import type { Methods } from "@kinquiria/workbench-server/protocol";
import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type FormEvent, useEffect, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { browserPage } from "../../bridge/native";
import { Icon } from "../../ui/Icon";
import { More, Say, SetDialog, Subject } from "./page";
import { useWork } from "./useWork";

type Connector = Methods["connectors.list"]["result"]["connectors"][number];
type Tried = Methods["connectors.add"]["result"];

const isAddress = (target: string) => /^[a-z][a-z0-9+.-]*:\/\//i.test(target.trim());

/**
 * Asks a connector for its tools. When it wants an account, its page opens in the browser of the person, and this waits until
 * they finish there.
 */
function useTry(onReady: () => void) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, problem, run } = useWork();
  const [waiting, setWaiting] = useState(false);
  const [refused, setRefused] = useState<string>();
  useEvent("connectors.changed", ({ signedIn, problem: why }) => {
    if (signedIn === undefined || !waiting) return;
    setWaiting(false);
    if (signedIn) onReady();
    else setRefused(why ?? t`The sign-in did not finish. Try it again.`);
  });
  useEffect(
    () =>
      waiting
        ? () => void bridge.request("connectors.cancel", {}).catch(() => undefined)
        : undefined,
    [bridge, waiting],
  );
  return {
    busy: busy || waiting,
    waiting,
    problem: problem ?? refused,
    attempt(ask: () => Promise<Tried>, web: boolean) {
      setRefused(undefined);
      // A browser opens a page only at the press itself.
      const page = web ? browserPage(bridge) : undefined;
      void run(async () => {
        try {
          const { state, url } = await ask();
          if (state === "sign-in" && url !== undefined) {
            setWaiting(true);
            page?.go(url);
            return;
          }
        } catch (error) {
          page?.drop();
          throw error;
        }
        page?.drop();
        onReady();
      });
    },
  };
}

function Waiting() {
  return (
    <p className="meta" role="status">
      <Trans>Sign in on the page that opened in your browser. This goes on when you finish.</Trans>
    </p>
  );
}

function AddConnector({ onClose }: { onClose(): void }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const { busy, waiting, problem, attempt } = useTry(onClose);
  const [target, setTarget] = useState("");
  const web = isAddress(target);
  const here = !web && target.trim() !== "";
  const add = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // What lets the person in is read once, and is never kept in the page.
    const form = new FormData(event.currentTarget);
    const said = (name: string) => form.get(name)?.toString() ?? "";
    attempt(
      () =>
        bridge.request("connectors.add", {
          name: said("name"),
          target,
          ...(web ? { key: said("key") } : { variables: said("variables") }),
        }),
      web,
    );
  };
  return (
    <SetDialog id="dlg-mcp" title={<Trans>Add a connector</Trans>} onClose={onClose}>
      <form onSubmit={add}>
        <label className="field-label" htmlFor="mcp-name">
          <Trans>Name</Trans>
        </label>
        <input className="input" id="mcp-name" name="name" type="text" required data-autofocus="" />
        <label className="field-label" htmlFor="mcp-cmd">
          <Trans>Command or address</Trans>
        </label>
        <input
          className="input mono"
          id="mcp-cmd"
          type="text"
          required
          spellCheck={false}
          autoComplete="off"
          value={target}
          aria-describedby="mcp-note"
          onChange={(event) => setTarget(event.target.value)}
        />
        {web && (
          <>
            <label className="field-label" htmlFor="mcp-key">
              <Trans>Key, if it asks for one</Trans>
            </label>
            <input
              className="input mono"
              id="mcp-key"
              name="key"
              type="password"
              autoComplete="off"
              placeholder={t`Paste the key`}
            />
          </>
        )}
        {here && (
          <>
            <label className="field-label" htmlFor="mcp-env">
              <Trans>Variables, if it needs them</Trans>
            </label>
            <textarea
              className="textarea mono"
              id="mcp-env"
              name="variables"
              rows={2}
              spellCheck={false}
              placeholder={t`NAME=value, one in each line`}
            />
          </>
        )}
        <p className="meta result-line" id="mcp-note">
          {web ? (
            <Trans>
              What the agent sends to it goes to this address. If it needs an account, its page
              opens in your browser.
            </Trans>
          ) : here ? (
            <Trans>It runs on this computer with your account: add only what you trust.</Trans>
          ) : (
            <Trans>The command that starts it on this computer, or its https:// address.</Trans>
          )}
        </p>
        {waiting && <Waiting />}
        <Say bad>{problem}</Say>
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <Trans>Test and add</Trans>
          </button>
        </div>
      </form>
    </SetDialog>
  );
}

function ConnectorRow({ connector }: { connector: Connector }) {
  const { t } = useLingui();
  const bridge = useBridge();
  const [works, setWorks] = useState(false);
  const { waiting, problem, attempt } = useTry(() => setWorks(true));
  const removing = useWork();
  const { id, name, target, tools, where } = connector;
  // What was just tried says more than what is kept.
  const wrong = problem ?? connector.problem;
  const count = plural(tools.length, { one: "# tool", other: "# tools" });
  return (
    <li>
      <div className="grow">
        <p className="row-title">{name}</p>
        <p className="meta" title={tools.join(", ")}>
          <span className="mono">{target}</span> · {count}
        </p>
        {wrong !== undefined && (
          <p className="meta">
            <span className="warn-line">
              <Icon name="alert" />
              {wrong}
            </span>
          </p>
        )}
        {waiting && <Waiting />}
        <Say>{works && wrong === undefined ? t`Tested now: it works.` : undefined}</Say>
        <Say bad>{removing.problem}</Say>
      </div>
      <div className="acts">
        <More
          name={name}
          rows={() => [
            {
              label: t`Test`,
              icon: "plug",
              run: () => {
                setWorks(false);
                attempt(() => bridge.request("connectors.test", { id }), where === "web");
              },
            },
            {
              label: t`Remove`,
              icon: "trash",
              run: () => void removing.run(() => bridge.request("connectors.remove", { id })),
            },
          ]}
        />
      </div>
    </li>
  );
}

/** Settings › Library and sources › Connectors (settings-sources.html#connectors): the programs whose tools the agent can use. */
export function Connectors() {
  const { t } = useLingui();
  const { data, error, reload } = useRequest("connectors.list", {});
  const [adding, setAdding] = useState(false);
  useEvent("connectors.changed", reload);
  const connectors = data?.connectors ?? [];
  return (
    <Subject
      id="connectors"
      label={t`Connectors (MCP)`}
      hint={data && (connectors.length === 0 ? t`none` : String(connectors.length))}
    >
      <p className="meta">
        <Trans>
          A connector gives the agent tools of another program. What it returns is marked as coming
          from outside.
        </Trans>
      </p>
      <Say bad>{error}</Say>
      {connectors.length > 0 && (
        <ul className="rows card" aria-label={t`Your connectors`}>
          {connectors.map((one) => (
            <ConnectorRow key={one.id} connector={one} />
          ))}
        </ul>
      )}
      <div className="adv-foot">
        <button className="btn btn-sm" type="button" onClick={() => setAdding(true)}>
          <Icon name="plus" />
          <Trans>Add a connector…</Trans>
        </button>
      </div>
      {adding && <AddConnector onClose={() => setAdding(false)} />}
    </Subject>
  );
}
