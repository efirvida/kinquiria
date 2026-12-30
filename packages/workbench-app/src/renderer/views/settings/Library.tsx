import type { Methods, Task } from "@kinquiria/workbench-server/protocol";
import type { MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { desktop, isDesktop } from "../../bridge/native";
import { SetupItem } from "../../setup/SetupItem";
import { useSetup } from "../../setup/useSetup";
import { Icon } from "../../ui/Icon";
import { Connectors } from "./Connectors";
import {
  Advanced,
  Block,
  KeyFields,
  keyFrom,
  More,
  PageHead,
  Say,
  SetDialog,
  Subject,
  SwitchSetting,
  TextSetting,
} from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

type Credential = Methods["sources.credentials.list"]["result"]["credentials"][number];
interface Service {
  readonly name: string;
  readonly covers: MessageDescriptor;
  /** Which key it takes, if any. */
  readonly key?: Credential["name"];
  /** It answers without its key, more slowly. */
  readonly open?: true;
  /** What a service with no key saved says, when it is not the usual. */
  readonly needs?: MessageDescriptor;
  /** The connector its test asks; full texts have none. */
  readonly connector?: string;
  readonly licence: MessageDescriptor;
  readonly wait: string;
  /** Its own pages, looked at on 2026-12-30. */
  readonly terms: string;
  readonly privacy: string;
}
const YOURS = msg`Licence of your institution`;
const SERVICES: readonly Service[] = [
  {
    name: "OpenAlex",
    covers: msg`All fields`,
    key: "OPENALEX_API_KEY",
    open: true,
    connector: "openalex",
    licence: msg({ message: "CC0" }),
    wait: "150 ms",
    terms: "https://openalex.org/OpenAlex_termsofservice.pdf",
    privacy: "https://openalex.org/privacy",
  },
  {
    name: "Crossref",
    covers: msg`DOIs and publishers’ records`,
    connector: "crossref",
    licence: msg`Facts, free to reuse`,
    wait: "100 ms",
    terms: "https://www.crossref.org/documentation/retrieve-metadata/rest-api/",
    privacy: "https://www.crossref.org/operations-and-sustainability/privacy/",
  },
  {
    name: "arXiv",
    covers: msg`Preprints in physics, mathematics and computing`,
    connector: "arxiv",
    licence: msg`CC0 for the records`,
    wait: "3 s",
    terms: "https://info.arxiv.org/help/api/tou.html",
    privacy: "https://info.arxiv.org/help/policies/privacy_policy.html",
  },
  {
    name: "Semantic Scholar",
    covers: msg`All fields, with citations`,
    key: "SEMANTIC_SCHOLAR_API_KEY",
    open: true,
    connector: "semanticscholar",
    licence: msg({ message: "ODC-BY" }),
    wait: "1.1 s",
    terms: "https://www.semanticscholar.org/product/api/license",
    privacy: "https://allenai.org/privacy-policy",
  },
  {
    name: "PubMed",
    covers: msg`Medicine and life sciences`,
    key: "NCBI_API_KEY",
    open: true,
    connector: "pubmed",
    licence: msg`NLM terms`,
    wait: "340 ms",
    terms: "https://www.ncbi.nlm.nih.gov/home/about/policies/",
    privacy: "https://www.nlm.nih.gov/privacy.html",
  },
  {
    name: "IEEE Xplore",
    covers: msg`Engineering and computing`,
    key: "IEEE_XPLORE_API_KEY",
    connector: "ieee",
    licence: msg`Licence of your key`,
    wait: "500 ms",
    terms: "https://developer.ieee.org/API_Terms_of_Use2",
    privacy: "https://www.ieee.org/security-privacy.html",
  },
  {
    name: "Web of Science",
    covers: msg`All fields`,
    key: "WOS_API_KEY",
    needs: msg`needs a key from your institution`,
    connector: "wos",
    licence: YOURS,
    wait: "1 s",
    terms: "https://clarivate.com/legal-center/terms-of-business/",
    privacy: "https://clarivate.com/privacy-center/",
  },
  {
    name: "Scopus",
    covers: msg`All fields`,
    key: "SCOPUS_API_KEY",
    needs: msg`needs a key from your institution`,
    connector: "scopus",
    licence: YOURS,
    wait: "500 ms",
    terms: "https://dev.elsevier.com/api_service_agreement.html",
    privacy: "https://www.elsevier.com/legal/privacy-policy",
  },
  {
    name: "Springer Open Access",
    covers: msg`Open full texts`,
    key: "SPRINGER_OA_API_KEY",
    licence: msg`CC BY, by article`,
    wait: "—",
    terms: "https://datasolutions.springernature.com/terms-conditions/",
    privacy: "https://link.springer.com/privacystatement",
  },
];

type Tested = { good: true } | { good: false; reason: string; refused: boolean };

/** One request to the service, only when the person asks for it. */
function useTest() {
  const { t } = useLingui();
  const bridge = useBridge();
  return async ({ connector, name }: Service): Promise<Tested> => {
    if (connector === undefined) return { good: true };
    const answer = await bridge.request("discover.search", {
      query: "test",
      providers: [connector],
      limit: 1,
    });
    const entry = answer.perProvider[0];
    if (entry?.status === "ok") return { good: true };
    const reason = entry?.reason ?? "";
    // The service itself said no to the key; anything else says nothing about the key.
    const refused = /\b40[13]\b/.test(reason);
    return {
      good: false,
      refused,
      reason: refused
        ? t`${name} refused the key.`
        : entry?.status === "offline"
          ? t`There is no network, so nothing was sent.`
          : entry?.status === "inactive_no_key"
            ? t`It needs a key.`
            : reason || t`${name} did not answer.`,
    };
  };
}

function KeyDialog({
  service,
  onClose,
  onChanged,
}: {
  service: Service & { key: Credential["name"] };
  onClose(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const test = useTest();
  // The test is a search, which needs a project.
  const { closed } = useSettings();
  const tests = service.connector !== undefined && !closed;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const save = async (form: HTMLFormElement) => {
    const credential = keyFrom(form);
    if (credential === undefined)
      return setProblem(t`Write the key, or the name of the variable that has it.`);
    setBusy(true);
    setProblem(undefined);
    try {
      await bridge.request("sources.credentials.set", { name: service.key, credential });
      const answer = tests ? await test(service) : undefined;
      if (answer === undefined || answer.good || !answer.refused) return onClose();
      await bridge.request("sources.credentials.clear", { name: service.key });
      setProblem(t`${answer.reason} The key was not kept.`);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  return (
    <SetDialog id="dlg-key" title={<Trans>Key for {service.name}</Trans>} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save(event.currentTarget);
        }}
      >
        <KeyFields first describedBy="src-key-note" />
        <p className="meta result-line" id="src-key-note">
          <Trans>
            Kept in a file only you can read. The agent can see that a key exists, never the key.
          </Trans>
        </p>
        <Say bad>{problem}</Say>
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={onClose}>
            <Trans>Cancel</Trans>
          </button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            {tests ? <Trans>Test and save</Trans> : <Trans>Save</Trans>}
          </button>
        </div>
      </form>
    </SetDialog>
  );
}

function ServiceRow({
  service,
  credential,
  onKey,
  onChanged,
}: {
  service: Service;
  credential: Credential | undefined;
  onKey(): void;
  onChanged(): void;
}) {
  const { t } = useLingui();
  const bridge = useBridge();
  const test = useTest();
  const { closed } = useSettings();
  const [said, setSaid] = useState<{ text: string; bad: boolean }>();
  const { name, key, open } = service;
  const has = credential?.set === true;
  // A variable was named and it is not there now.
  const lost = !has && credential?.environment ? credential.environment : undefined;
  const access =
    key === undefined
      ? t`no key needed`
      : has
        ? credential?.environment
          ? t`key in ${credential.environment}`
          : t`key saved`
        : open
          ? t`works without a key, with lower limits`
          : service.needs
            ? t(service.needs)
            : t`needs a key`;
  const act = (work: () => Promise<{ text: string; bad: boolean }>) => {
    setSaid(undefined);
    work().then(setSaid, (error: unknown) => setSaid({ text: messageOf(error), bad: true }));
  };
  const usable = open || key === undefined || has;
  return (
    <li>
      <div className="grow">
        <p className="row-title">{name}</p>
        <p className="meta">
          {lost === undefined ? (
            `${t(service.covers)} · ${access}`
          ) : (
            <span className="warn-line">
              <Icon name="alert" />
              <Trans>The variable {lost} is empty, so its key is not used.</Trans>
            </span>
          )}
        </p>
        <Say bad={said?.bad ?? false}>{said?.text}</Say>
      </div>
      <div className="acts">
        {!usable && (
          <button
            className="btn btn-sm"
            type="button"
            aria-label={lost ? t`Replace the key for ${name}` : t`Add a key for ${name}`}
            onClick={onKey}
          >
            {lost ? <Trans>Replace the key…</Trans> : <Trans>Add a key…</Trans>}
          </button>
        )}
        {(usable || lost !== undefined) && (
          <More
            name={name}
            rows={() => [
              ...(usable && service.connector !== undefined && !closed
                ? [
                    {
                      label: t`Test`,
                      icon: "plug" as const,
                      run: () =>
                        act(async () => {
                          const answer = await test(service);
                          return answer.good
                            ? { text: t`Tested now: it works.`, bad: false }
                            : { text: answer.reason, bad: true };
                        }),
                    },
                  ]
                : []),
              ...(usable && key !== undefined
                ? [
                    {
                      label: has ? t`Replace the key…` : t`Add a key…`,
                      icon: "key" as const,
                      run: onKey,
                    },
                  ]
                : []),
              ...(key !== undefined && (has || lost !== undefined)
                ? [
                    {
                      label: t`Remove the key`,
                      icon: "trash" as const,
                      run: () =>
                        act(async () => {
                          await bridge.request("sources.credentials.clear", { name: key });
                          onChanged();
                          return {
                            text: open
                              ? t`Key removed.`
                              : t`Key removed. This service is not used until you add one.`,
                            bad: false,
                          };
                        }),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </div>
    </li>
  );
}

function Services() {
  const { t } = useLingui();
  const saved = useRequest("sources.credentials.list", {});
  const [asked, setAsked] = useState<Service>();
  return (
    <Block
      id="services"
      title={t`Search services`}
      shared
      note={
        <Trans>
          The agent and Discover search these. Nothing enters your library until you accept it.
        </Trans>
      }
    >
      <Say bad>{saved.error}</Say>
      <ul className="rows card" aria-label={t`Search services`}>
        {SERVICES.map((service) => (
          <ServiceRow
            key={service.name}
            service={service}
            credential={saved.data?.credentials.find(({ name }) => name === service.key)}
            onKey={() => setAsked(service)}
            onChanged={saved.reload}
          />
        ))}
      </ul>
      {asked?.key !== undefined && (
        <KeyDialog
          service={{ ...asked, key: asked.key }}
          onClose={() => setAsked(undefined)}
          onChanged={saved.reload}
        />
      )}
    </Block>
  );
}

function NewReferences() {
  const { t } = useLingui();
  return (
    <Block id="new-refs" title={t`New references`}>
      <div className="card rows">
        <SwitchSetting
          name="library.complete"
          label={t`Complete new references automatically`}
          note={
            <Trans>
              What a new reference lacks, such as its abstract, its pages or the ORCID of its
              authors, is asked of Crossref, OpenAlex and doi.org. Only its DOI is sent, and nothing
              you wrote is changed. For those you already had: Library, More, Complete this library.
            </Trans>
          }
        />
      </div>
    </Block>
  );
}

function Retractions() {
  const { t } = useLingui();
  return (
    <Block id="retractions" title={t`Retractions`}>
      <div className="card rows">
        <SwitchSetting
          name="library.retractions"
          label={t`Check for retractions every month`}
          note={
            <Trans>
              Crossref and OpenAlex are asked again about each reference with a DOI, while the
              application is open. Only its DOI is sent. What they report waits for you in For you,
              with what rests on it; a correction is shown in the details of the reference.
            </Trans>
          }
        />
      </div>
    </Block>
  );
}

function Contact() {
  const { t } = useLingui();
  return (
    <Block id="contact" title={t`Contact email`} shared>
      <div className="card rows">
        <TextSetting
          name="sources.contactEmail"
          id="contact-mail"
          type="email"
          label={t`Your email`}
          note={
            <Trans>
              OpenAlex, Crossref and Unpaywall ask for it, and answer faster when they have it. It
              is sent only to them.
            </Trans>
          }
          refusal={t`This is not an email address. It was not saved.`}
        />
      </div>
    </Block>
  );
}

const isPreparing = (task: Task): task is Extract<Task, { kind: "embedding" }> =>
  task.kind === "embedding" &&
  task.phase === "embedding" &&
  (task.state === "queued" || task.state === "running");

function SearchIndex() {
  const { t, i18n } = useLingui();
  const bridge = useBridge();
  const setup = useSetup();
  const index = useRequest("settings.index", {});
  const tasks = useRequest("tasks.list", {});
  const { busy, problem, run } = useWork();
  useEvent("task.updated", ({ task }) => {
    if (task.kind !== "embedding") return;
    tasks.reload();
    if (task.state !== "queued" && task.state !== "running") index.reload();
  });
  const { data } = index;
  const missing = data?.outOfDate ?? 0;
  const full = data?.fullText ?? 0;
  const abstract = data?.abstractOnly ?? 0;
  const preparing = tasks.data?.tasks.find(isPreparing);
  const embedding = data?.embedding;
  const done = i18n.number(preparing?.progress?.done ?? embedding?.embedded ?? 0);
  const total = i18n.number(preparing?.progress?.total ?? embedding?.chunks ?? 0);
  const on = setup.found.data;
  return (
    <Block id="index" title={t`Search in your library`}>
      <ul className="rows card" aria-label={t`Search in your library`}>
        <li>
          <div className="grow">
            <p className="row-title">
              <Trans>Search index</Trans>
            </p>
            <p className="meta">
              {busy ? (
                <Trans>Rebuilding. Search goes on working meanwhile.</Trans>
              ) : data === undefined ? (
                (index.error ?? <Trans>Reading the search index…</Trans>)
              ) : data.status !== "available" || data.state === undefined ? (
                data.reason
              ) : data.state === "not_built" ? (
                <Trans>Not made yet.</Trans>
              ) : missing > 0 ? (
                <span className="warn-line">
                  <Icon name="alert" />
                  <span>
                    {plural(missing, {
                      one: "Out of date: # reference is not in it yet, so a search can miss it.",
                      other:
                        "Out of date: # references are not in it yet, so a search can miss them.",
                    })}
                  </span>
                </span>
              ) : (
                <Trans>
                  Up to date. {plural(full, { one: "# reference", other: "# references" })} with
                  full text, {abstract} with the abstract only.
                </Trans>
              )}
            </p>
            <Say bad>{problem}</Say>
          </div>
          <div className="acts">
            {data?.state !== undefined && (
              <button
                className="btn btn-sm"
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(() => bridge.request("settings.index.rebuild", {})).then(index.reload)
                }
              >
                <Trans>Rebuild</Trans>
              </button>
            )}
          </div>
        </li>
        {on !== undefined && (
          <SetupItem
            id="meaning"
            on={on}
            setup={setup}
            ready={
              preparing && (
                <>
                  <Trans>
                    Preparing {done} of {total} passages. Those not ready yet are found by their
                    words only.
                  </Trans>{" "}
                  <button
                    className="btn btn-ghost btn-sm"
                    type="button"
                    onClick={() =>
                      void run(() =>
                        bridge.request("settings.index.embed.cancel", { taskId: preparing.id }),
                      ).then(tasks.reload)
                    }
                  >
                    <Trans>Stop</Trans>
                  </button>
                </>
              )
            }
          />
        )}
      </ul>
    </Block>
  );
}

function Terms() {
  const { t } = useLingui();
  return (
    <Subject id="terms" label={t`Terms and limits of each service`}>
      <div className="tbl">
        <table className="table is-wrap" aria-label={t`Terms and limits`}>
          <colgroup>
            <col style={{ width: "190px" }} />
            <col />
            <col style={{ width: "110px" }} />
            <col style={{ width: "150px" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <Trans>Service</Trans>
              </th>
              <th scope="col">
                <Trans>Licence of its data</Trans>
              </th>
              <th scope="col">
                <Trans>Wait between</Trans>
              </th>
              <th scope="col">
                <Trans>Read more</Trans>
              </th>
            </tr>
          </thead>
          <tbody>
            {SERVICES.map(({ name, licence, wait, terms, privacy }) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{t(licence)}</td>
                <td>{wait}</td>
                <td>
                  <a href={terms} target="_blank" rel="noreferrer" aria-label={t`Terms of ${name}`}>
                    <Trans>Terms</Trans>
                  </a>
                  {" · "}
                  <a
                    href={privacy}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={t`Privacy at ${name}`}
                  >
                    <Trans>Privacy</Trans>
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Subject>
  );
}

function PublisherRules() {
  const { t } = useLingui();
  const bridge = useBridge();
  const { data, error } = useRequest("library.fullTexts.rules", {});
  const { problem, run } = useWork();
  const own = data?.own ?? [];
  const bad = own.filter((rule) => rule.problem !== undefined).length;
  const included = data?.included ?? 0;
  const good = own.length - bad;
  const hint = [
    t`${included} included`,
    ...(good > 0 ? [t`${good} yours`] : []),
    ...(bad > 0 ? [t`${bad} with an error`] : []),
  ].join(", ");
  const open = (path?: string) =>
    void run(() => desktop(bridge).request("shell.openRules", path === undefined ? {} : { path }));
  return (
    <Subject id="publishers" label={t`Publisher rules`} hint={data && hint}>
      <p className="meta">
        <Trans>
          They say where a publisher keeps the full text of an open article. They are used by
          themselves. You can add your own as files.
        </Trans>
      </p>
      <Say bad>{problem ?? error}</Say>
      {own.length > 0 && (
        <ul className="rows card" aria-label={t`Your publisher rules`}>
          {own.map((rule) => {
            const file = rule.path.replace(/^.*[\\/]/, "");
            const where =
              rule.scope === "project" ? t`Only for this project` : t`For every project`;
            return (
              <li key={rule.path}>
                <div className="grow">
                  <p className="row-title">{file}</p>
                  <p className="meta">
                    {rule.problem === undefined ? (
                      [where, rule.name].filter(Boolean).join(" · ")
                    ) : (
                      <span className="warn-line">
                        <Icon name="alert" />
                        <Trans>Not used: {rule.problem}</Trans>
                      </span>
                    )}
                  </p>
                </div>
                {isDesktop() && (
                  <div className="acts">
                    <button
                      className="btn btn-sm btn-ghost"
                      type="button"
                      aria-label={t`Open file ${file}`}
                      onClick={() => open(rule.path)}
                    >
                      <Trans>Open file</Trans>
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {isDesktop() ? (
        <div className="adv-foot">
          <button className="btn btn-sm" type="button" onClick={() => open()}>
            <Icon name="folder-open" />
            <Trans>Open the folder</Trans>
          </button>
        </div>
      ) : (
        data && <p className="meta mono">{data.folder}</p>
      )}
    </Subject>
  );
}

/** Settings › Library and sources (settings-sources.html). */
export function Library() {
  const { t } = useLingui();
  const { closed } = useSettings();
  return (
    <>
      <PageHead title={t`Library and sources`}>
        <Trans>Where papers are searched, and how your library is read and searched.</Trans>
      </PageHead>
      <Services />
      <NewReferences />
      <Retractions />
      <Contact />
      {!closed && <SearchIndex />}
      <Advanced page="sources" hint={t`Terms, publisher rules, connectors`}>
        <Terms />
        {!closed && <PublisherRules />}
        <Connectors />
      </Advanced>
    </>
  );
}
