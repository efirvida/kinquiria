import type { Methods } from "@gentle-science/workbench-server/protocol";
import { Fragment, useState } from "react";
import { messageOf, useBridge, useRequest } from "../../bridge/bridge";
import { HREF } from "../../route";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable } from "../../ui/Unavailable";
import { credentialFrom, Head, Section } from "./shared";

type Credential = Methods["sources.credentials.list"]["result"]["credentials"][number];
const info: Record<string, { name: string; covers: string; access: string; rate: string }> = {
  OPENALEX_API_KEY: {
    name: "OpenAlex",
    covers: "Works, authors, institutions and citations across all fields",
    access: "Key optional",
    rate: "150 ms apart",
  },
  SEMANTIC_SCHOLAR_API_KEY: {
    name: "Semantic Scholar",
    covers: "Papers across fields, with citation links",
    access: "Key optional",
    rate: "1.1 s apart; a key raises the limit",
  },
  NCBI_API_KEY: {
    name: "PubMed",
    covers: "Biomedicine and life sciences, through NCBI E-utilities",
    access: "Key optional",
    rate: "340 ms apart; a key raises the limit",
  },
  IEEE_XPLORE_API_KEY: {
    name: "IEEE Xplore",
    covers: "Engineering, electronics and computing; metadata search",
    access: "Key required",
    rate: "500 ms apart",
  },
  SCOPUS_API_KEY: {
    name: "Scopus",
    covers: "Multidisciplinary abstracts and citations (Elsevier)",
    access: "Key required",
    rate: "500 ms apart",
  },
  WOS_API_KEY: {
    name: "Web of Science",
    covers: "Multidisciplinary citation index (Clarivate)",
    access: "Key required",
    rate: "1 s apart",
  },
  SPRINGER_OA_API_KEY: {
    name: "Springer Open Access",
    covers: "Open-access full texts by DOI, used when fetching papers",
    access: "Key required",
    rate: "Not set yet",
  },
};
/** The discovery connector each row tests through; Springer Open Access fetches full texts and has no search connector. */
const CONNECTOR: Record<string, string> = {
  OPENALEX_API_KEY: "openalex",
  crossref: "crossref",
  arxiv: "arxiv",
  SEMANTIC_SCHOLAR_API_KEY: "semanticscholar",
  NCBI_API_KEY: "pubmed",
  IEEE_XPLORE_API_KEY: "ieee",
  SCOPUS_API_KEY: "scopus",
  WOS_API_KEY: "wos",
};

export function Sources({ onChanged }: { onChanged(): void }) {
  const bridge = useBridge();
  const credentials = useRequest("sources.credentials.list", {});
  const [editing, setEditing] = useState<Credential["name"] | undefined>();
  const userSettings = useRequest("settings.get", { scope: "user" });
  const [environment, setEnvironment] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [testing, setTesting] = useState<string>();
  /** One request to the connector, only when the person presses Test; the answer says what happened. */
  const test = async (row: string, label: string) => {
    const id = CONNECTOR[row];
    if (id === undefined) return;
    setTesting(row);
    setFailed(false);
    setNotice(undefined);
    try {
      const answer = await bridge.request("discover.search", {
        query: "test",
        providers: [id],
        limit: 1,
      });
      const entry = answer.perProvider[0];
      const bad = entry === undefined || entry.status !== "ok";
      setFailed(bad);
      setNotice(
        entry === undefined
          ? `${label}: no answer`
          : entry.status === "ok"
            ? `${label}: reached the service, ${entry.count ?? 0} result${entry.count === 1 ? "" : "s"} for a test query`
            : entry.status === "inactive_no_key"
              ? `${label}: needs a key`
              : entry.status === "offline"
                ? `${label}: offline, nothing was sent`
                : `${label}: ${entry.reason ?? "the service answered with an error"}`,
      );
    } catch (error) {
      setFailed(true);
      setNotice(`${label}: ${messageOf(error)}`);
    } finally {
      setTesting(undefined);
    }
  };
  const change = async (name: Credential["name"], form?: HTMLFormElement) => {
    const credential = form ? credentialFrom(new FormData(form)) : undefined;
    form?.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach((input) => {
      input.value = "";
    });
    setBusy(true);
    setFailed(false);
    setNotice(undefined);
    try {
      if (form) {
        if (!credential) {
          setFailed(true);
          setNotice("Provide an API key or a named environment variable.");
          return;
        }
        await bridge.request("sources.credentials.set", { name, credential });
      } else await bridge.request("sources.credentials.clear", { name });
      setEditing(undefined);
      credentials.reload();
      onChanged();
      setNotice(form ? "Credential saved. Its value is never shown back." : "Credential cleared.");
    } catch {
      setFailed(true);
      setNotice(
        "Could not save this credential. Check the key or environment variable name; values are never shown back.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Head title="Data sources">
        Where the agent can search for literature and fetch full texts. Keyed providers are
        implemented but stay inactive until you supply a key.
      </Head>
      <Section
        title="Literature connectors"
        description="Every search is spaced out to respect each service, and every result enters the library as a candidate you accept."
      >
        <div className="tbl">
          <table className="table tall source-connectors" aria-label="Literature connectors">
            <colgroup>
              <col className="connector-name" />
              <col />
              <col className="connector-access" />
              <col className="connector-state" />
              <col className="connector-rate" />
              <col className="connector-actions" />
            </colgroup>
            <thead>
              <tr>
                {["Connector", "Covers", "Access", "Status", "Rate limit", "Actions"].map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(
                [
                  "OPENALEX_API_KEY",
                  "crossref",
                  "arxiv",
                  "SEMANTIC_SCHOLAR_API_KEY",
                  "NCBI_API_KEY",
                  "IEEE_XPLORE_API_KEY",
                  "SCOPUS_API_KEY",
                  "WOS_API_KEY",
                  "SPRINGER_OA_API_KEY",
                ] as const
              ).map((name) => {
                if (name === "crossref" || name === "arxiv")
                  return (
                    <tr key={name}>
                      <td>
                        <span className="cell-title">
                          {name === "crossref" ? "Crossref" : "arXiv"}
                        </span>
                        <span className="sub">No credential</span>
                      </td>
                      <td className="muted">
                        {name === "crossref"
                          ? "DOIs and metadata for publisher-registered works"
                          : "Preprints in physics, mathematics, computer science and biology"}
                      </td>
                      <td>Open</td>
                      <td>
                        <span className="st is-on">
                          <Icon name="check-circle" />
                          Active
                        </span>
                      </td>
                      <td className="muted">
                        {name === "crossref" ? "100 ms apart" : "3 s apart, as the service asks"}
                      </td>
                      <td className="r">
                        <div className="acts">
                          <button
                            className="btn btn-sm btn-ghost"
                            type="button"
                            disabled={testing !== undefined}
                            onClick={() =>
                              void test(name, name === "crossref" ? "Crossref" : "arXiv")
                            }
                          >
                            Test
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                const c = credentials.data?.credentials.find(
                  (credential) => credential.name === name,
                );
                if (!c) return null;
                const details = info[c.name] ?? {
                  name: c.name,
                  covers: "",
                  access: "Key required",
                  rate: "Not set yet",
                };
                const open = editing === c.name;
                return (
                  <Fragment key={c.name}>
                    <tr className={open ? "is-open" : undefined}>
                      <td>
                        <span className="cell-title">{details.name}</span>
                        <span className="sub mono">{c.name}</span>
                      </td>
                      <td className="muted">{details.covers}</td>
                      <td>{details.access}</td>
                      <td>
                        <span
                          className={`st ${c.set || details.access === "Key optional" ? "is-on" : "is-off"}`}
                        >
                          <Icon
                            name={
                              c.set
                                ? "key"
                                : details.access === "Key optional"
                                  ? "check-circle"
                                  : "circle-dashed"
                            }
                          />
                          {c.set
                            ? "Key set"
                            : details.access === "Key optional"
                              ? "Active"
                              : "Inactive — no key"}
                        </span>
                        {c.environment && <span className="sub mono">{c.environment}</span>}
                        {!c.set && details.access === "Key optional" && (
                          <span className="sub">works without a key</span>
                        )}
                      </td>
                      <td className="muted">{details.rate}</td>
                      <td>
                        <div className="acts">
                          <button
                            className="btn btn-sm"
                            type="button"
                            onClick={() => setEditing(open ? undefined : c.name)}
                          >
                            {c.set || c.environment ? "Replace key…" : "Set key…"}
                          </button>
                          <button
                            className="btn btn-sm btn-ghost"
                            type="button"
                            disabled={testing !== undefined && CONNECTOR[c.name] !== undefined}
                            {...(CONNECTOR[c.name] === undefined
                              ? unavailable("Testing has no search connector for this source")
                              : {})}
                            onClick={() => void test(c.name, details.name)}
                          >
                            Test
                          </button>
                        </div>
                      </td>
                    </tr>
                    {open && (
                      <tr className="is-expand">
                        <td colSpan={6}>
                          <form
                            className="keybox"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void change(c.name, e.currentTarget);
                            }}
                          >
                            <div>
                              <h3>Key for {details.name}</h3>
                              <p className="meta">
                                Credential name <code className="mono">{c.name}</code>. Get a key
                                from the{" "}
                                {c.name === "SCOPUS_API_KEY"
                                  ? "Elsevier developer portal; it is tied to your institution or account."
                                  : `${details.name} developer portal.`}
                              </p>
                              <label className="field-label" htmlFor="source-key">
                                API key
                              </label>
                              <input
                                className="input"
                                id="source-key"
                                type="password"
                                name="key"
                                autoComplete="off"
                                placeholder="Paste the key"
                                disabled={environment}
                              />
                              <div className="never">
                                <Icon name="lock" />
                                <p>
                                  <strong>
                                    The agent can see that a key exists, never its value.
                                  </strong>{" "}
                                  You type it here. It is not shown again, not passed to a model and
                                  not written to any log.
                                </p>
                              </div>
                            </div>
                            <div>
                              <h3>Where it is kept</h3>
                              <div
                                className="choices"
                                role="radiogroup"
                                aria-label={`Where the ${details.name} key is kept`}
                              >
                                <label className="choice">
                                  <input
                                    type="radio"
                                    name="source-store"
                                    checked={!environment}
                                    onChange={() => setEnvironment(false)}
                                  />
                                  <span>
                                    <span className="row-title">Stored in an owner-only file</span>
                                    <span className="meta">
                                      Only your account can read it. Use this on your own computer.
                                    </span>
                                  </span>
                                </label>
                                <label className="choice">
                                  <input
                                    type="radio"
                                    name="source-store"
                                    checked={environment}
                                    onChange={() => setEnvironment(true)}
                                  />
                                  <span>
                                    <span className="row-title">
                                      Read from environment variable{" "}
                                      <code className="mono">{c.name}</code>
                                    </span>
                                    <span className="meta">
                                      Nothing is stored by the app. Use this when a secrets manager
                                      sets it.
                                    </span>
                                  </span>
                                </label>
                                {environment && (
                                  <input type="hidden" name="environment" value={c.name} />
                                )}
                              </div>
                              <div className="card-actions">
                                <button
                                  className="btn btn-primary btn-sm"
                                  type="submit"
                                  disabled={busy}
                                >
                                  <Icon name="check" />
                                  Save
                                </button>
                                <button
                                  className="btn btn-sm"
                                  type="button"
                                  {...unavailable("Source credential testing has no server method")}
                                >
                                  Save and test
                                </button>
                                <button
                                  className="btn btn-ghost btn-sm"
                                  type="button"
                                  onClick={() => setEditing(undefined)}
                                >
                                  Cancel
                                </button>
                                {(c.set || c.environment) && (
                                  <button
                                    className="btn btn-ghost btn-sm"
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void change(c.name)}
                                  >
                                    Remove key
                                  </button>
                                )}
                              </div>
                            </div>
                          </form>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {(notice ?? credentials.error) && (
          <p
            className={`notice${failed ? " is-error" : ""}`}
            role={failed || credentials.error ? "alert" : "status"}
          >
            {notice ?? credentials.error}
          </p>
        )}
      </Section>
      <Section
        title="Full text and extraction"
        description="How papers are found as full text and turned into structured text."
      >
        <div className="card rows">
          <form
            className="set-row"
            key={String(userSettings.data?.values["sources.contactEmail"]?.value ?? "")}
            onSubmit={async (e) => {
              e.preventDefault();
              const value = new FormData(e.currentTarget).get("email")?.toString() ?? "";
              try {
                await bridge.request("settings.set", {
                  scope: "user",
                  key: "sources.contactEmail",
                  value,
                });
                userSettings.reload();
                setNotice("Saved");
              } catch {
                setFailed(true);
                setNotice("Invalid setting value.");
              }
            }}
          >
            <div>
              <p className="row-title">
                Unpaywall <span className="tag">Used for polite access</span>
              </p>
              <p className="meta">
                Finds legal open-access copies by DOI. The service asks for a contact email so it
                can reach you if a client misbehaves.
              </p>
            </div>
            <div className="ctl">
              <label className="sr-only" htmlFor="unpaywall-email">
                Contact email for Unpaywall
              </label>
              <input
                className="input"
                id="unpaywall-email"
                name="email"
                type="email"
                autoComplete="off"
                defaultValue={String(
                  userSettings.data?.values["sources.contactEmail"]?.value ?? "",
                )}
              />
              <button className="btn btn-sm" type="submit">
                Save
              </button>
            </div>
          </form>
          <div className="set-row">
            <div>
              <p className="row-title">
                GROBID <span className="tag">Local service</span>
              </p>
              <p className="meta">
                Reads PDFs into structured text and reference lists. Runs on this machine, in a
                managed environment; nothing is uploaded.
              </p>
            </div>
            <a className="btn btn-ghost btn-sm" href={HREF["settings-tools"]}>
              See Tools and packages
            </a>
          </div>
          <Unavailable title="GROBID installation">
            Managed tool installation is not yet available.
          </Unavailable>
        </div>
        <aside className="callout is-tight" aria-label="Lawful access">
          <Icon name="info" />
          <p>
            <strong>Only open or licensed copies.</strong> Nothing is downloaded through a proxy you
            did not configure.
          </p>
        </aside>
      </Section>
      <Section
        title="Other connectors (MCP servers)"
        action={
          <button
            type="button"
            className="btn btn-sm"
            {...unavailable("External connector registration has no server method")}
          >
            <Icon name="plus" />
            Add server…
          </button>
        }
      >
        <div className="card empty">
          <span className="tile" aria-hidden="true">
            <Icon name="plug" size="lg" />
          </span>
          <div>
            <p className="row-title">No MCP servers added</p>
            <p className="meta">
              An MCP server gives the agent tools from another program. Tools from MCP servers run
              outside the ledger’s provenance unless they are wrapped, so treat what they return as
              unrecorded.
            </p>
          </div>
        </div>
      </Section>
    </>
  );
}
