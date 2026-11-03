// biome-ignore-all lint/style/noNonNullAssertion: indexes are checked by the surrounding length guards
import { useEffect, useState } from "react";
import { messageOf, useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable, unavailableBecause } from "../../ui/Unavailable";
import { NotebookKernel } from "./NotebookKernel";
import { NotebookPermissions } from "./NotebookPermissions";
import { Head, Section, Toggle, useSettings } from "./shared";

const tools = [
  [
    "Writing",
    "TeX distribution: Tectonic",
    "Light engine, fetches packages on demand. Used for builds by default.",
    "MIT",
    "conda-forge",
  ],
  [
    "Writing",
    "TeX distribution: TeX Live (full)",
    "Needed for documents that use --shell-escape or minted.",
    "Various free licences",
    "TeX Live",
  ],
  [
    "Writing",
    "LTeX+",
    "Grammar and spelling for LaTeX, offline. Bundles Java.",
    "MPL-2.0",
    "GitHub release",
  ],
  [
    "Writing",
    "texlab",
    "LaTeX language server: completion for references, citations, labels and outline. Separate process.",
    "GPL-3.0-or-later",
    "conda-forge",
  ],
  [
    "Writing",
    "Pandoc",
    "Optional. Only for DOCX export. Separate process.",
    "GPL-2.0-or-later",
    "conda-forge",
  ],
  ["Kernels", "ipykernel", "Python kernel for notebooks.", "BSD-3-Clause", "conda-forge"],
  ["Kernels", "IRkernel", "R kernel for notebooks.", "MIT", "conda-forge"],
  [
    "Kernels",
    "IJulia",
    "Julia kernel for notebooks. Needs a Julia environment.",
    "MIT",
    "julia-forge",
  ],
  [
    "Extraction",
    "GROBID",
    "Reads PDFs into structured text and reference lists, locally.",
    "Apache-2.0",
    "Managed environment",
  ],
  [
    "Viewers",
    "Meshes and fields (VTK)",
    "For structural mechanics, fluid dynamics and geophysics.",
    "BSD-3-Clause",
    "Plugin registry",
  ],
  [
    "Viewers",
    "Molecules",
    "For chemistry, structural biology and materials.",
    "MIT",
    "Plugin registry",
  ],
  ["Viewers", "FITS images", "For astronomy and astrophysics.", "BSD-3-Clause", "Plugin registry"],
  [
    "Viewers",
    "HDF5 and NetCDF",
    "For climate, earth observation and simulation output.",
    "BSD-3-Clause",
    "Plugin registry",
  ],
] as const;
const when = (iso: string): string => {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const megabytes = (bytes: number): string =>
  bytes < 1_000_000
    ? `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / 1000))} kB`
    : `${Math.round(bytes / 1_000_000)} MB`;

function SearchIndex({ index }: { index: ReturnType<typeof useRequest<"settings.index">> }) {
  const bridge = useBridge();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const data = index.data;
  if (data === undefined || data.status !== "available" || data.state === undefined) {
    return (
      <div className="card">
        <Unavailable title="Search index">
          {data?.reason ?? index.error ?? "Reading the search index."}
        </Unavailable>
      </div>
    );
  }
  const total = data.sources ?? 0;
  const full = data.fullText ?? 0;
  const abstract = data.abstractOnly ?? 0;
  const missing = data.notIndexed ?? 0;
  const share = (n: number) => (total === 0 ? 0 : (n / total) * 100);
  const rebuild = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      await bridge.request("settings.index.rebuild", {});
      index.reload();
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const current = data.state === "built";
  return (
    <div className="card status-card">
      <div className="status-top">
        <span className="status-ico">
          <Icon name="database" size="lg" />
        </span>
        <div className="grow">
          <p className={`st${current ? " is-on" : ""}`}>
            <Icon name={current ? "check-circle" : "alert"} />
            {data.state === "not_built"
              ? "Not built yet"
              : `Up to date · rebuilt ${when(data.builtAt ?? "")}`}
          </p>
          <p className="card-sub">
            The index is derived from your library and ledger; rebuilding loses nothing.
          </p>
        </div>
        <button className="btn btn-sm btn-ghost" type="button" disabled={busy} onClick={rebuild}>
          <Icon name="refresh" />
          Rebuild
        </button>
      </div>
      {failure !== undefined && (
        <p className="meta" role="alert">
          {failure}
        </p>
      )}
      <dl className="facts">
        <div>
          <dt>Backend</dt>
          <dd>
            {data.backend === "hybrid"
              ? "Lexical (SQLite FTS5) + meaning"
              : "Lexical (SQLite FTS5)"}
          </dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd className="tnum">{megabytes(data.sizeBytes ?? 0)}</dd>
        </div>
        <div>
          <dt>Sources</dt>
          <dd className="tnum">{total} in the library</dd>
        </div>
        <div>
          <dt>Languages</dt>
          <dd className="tnum">{languageList(data.languages ?? [])}</dd>
        </div>
      </dl>
      <div
        className="diskbar"
        role="img"
        aria-label={`Coverage of ${total} sources: ${full} full text, ${abstract} abstract only, ${missing} not indexed`}
      >
        <span style={{ width: `${share(full)}%` }} />
        <span style={{ width: `${share(abstract)}%` }} />
        <span style={{ width: `${share(missing)}%` }} />
      </div>
      <div className="disk-legend">
        <span>
          <i />
          Full text <b className="tnum">{full}</b>
        </span>
        <span>
          <i />
          Abstract only <b className="tnum">{abstract}</b>
        </span>
        <span>
          <i />
          Not indexed <b className="tnum">{missing}</b>
        </span>
        <span className="muted">of {total} sources</span>
      </div>
      <MeaningSearch data={data} sources={total} reload={index.reload} />
    </div>
  );
}

type IndexData = NonNullable<ReturnType<typeof useRequest<"settings.index">>["data"]>;
type EmbeddingTask = Extract<
  NonNullable<ReturnType<typeof useRequest<"tasks.list">>["data"]>["tasks"][number],
  { kind: "embedding" }
>;

const languageName = (code: string): string => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
};
const languageList = (languages: readonly { language: string; sources: number }[]): string =>
  languages.length === 0
    ? "—"
    : languages.map((entry) => `${languageName(entry.language)} ${entry.sources}`).join(" · ");

/** The optional meaning-search model: consent, download, and the vectors being prepared (ADR-0018 decisions 9 and 13). */
function MeaningSearch({
  data,
  sources,
  reload,
}: {
  data: IndexData;
  sources: number;
  reload: () => void;
}) {
  const bridge = useBridge();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [tasks, setTasks] = useState<Record<string, EmbeddingTask>>({});
  const listed = useRequest("tasks.list", {});
  useEffect(() => {
    const known = (listed.data?.tasks ?? []).filter(
      (task): task is EmbeddingTask => task.kind === "embedding",
    );
    setTasks((current) => ({ ...Object.fromEntries(known.map((t) => [t.id, t])), ...current }));
  }, [listed.data]);
  useEvent("task.updated", ({ task }) => {
    if (task.kind !== "embedding") return;
    setTasks((current) => ({ ...current, [task.id]: task }));
    if (task.state !== "queued" && task.state !== "running") reload();
  });
  const embedding = data.embedding;
  if (embedding === undefined) return null;
  const live = Object.values(tasks).filter(
    (task) => task.state === "queued" || task.state === "running",
  );
  const downloading = live.find((task) => task.phase === "downloading_model");
  const preparing = live.find((task) => task.phase === "embedding");
  const ready = embedding.modelInstalled && embedding.state === "ready";
  const state: "missing" | "downloading" | "embedding" | "ready" =
    downloading !== undefined
      ? "downloading"
      : ready
        ? "ready"
        : embedding.modelInstalled
          ? "embedding"
          : "missing";
  const runtimeMissing = !embedding.runtimeAvailable;
  const percent = (done: number, total: number) =>
    total <= 0 ? 0 : Math.min(100, Math.round((done / total) * 100));
  const stop = async (task: EmbeddingTask | undefined) => {
    if (task === undefined) return;
    try {
      await bridge.request("settings.index.embed.cancel", { taskId: task.id });
    } catch (error) {
      setFailure(messageOf(error));
    }
  };
  const download = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      const started = await bridge.request("settings.index.model.download", { consent: true });
      setAsking(false);
      void started;
      listed.reload();
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setBusy(false);
    }
  };
  const chunks = embedding.chunks;
  const done = preparing?.progress?.done ?? embedding.embedded;
  const total = preparing?.progress?.total ?? chunks;
  const fetched = downloading?.progress?.done ?? 0;
  const expected = downloading?.progress?.total ?? 0;
  const mb = (bytes: number) => Math.round(bytes / 1_000_000);
  const pace = percent(done, total);
  const pull = percent(fetched, expected);
  return (
    <div className="idx-model">
      <div className="idx-model-row">
        <span className="tile">
          <Icon name="sparkle" />
        </span>
        <div className="grow">
          <p className="row-title">Search by meaning</p>
          <p className="meta">
            Finds passages that say the same thing in other words, and across Spanish and English.
            It runs on this computer; no text leaves it. Without it, search matches words only.
          </p>
          <p className="meta idx-model-facts">
            <span className="mono">{embedding.model.replace(/^.*\//, "")}</span> ·{" "}
            <span className="tnum">118 MB</span> · MIT · downloaded once from huggingface.co
          </p>
        </div>
        <div className="idx-model-state">
          {state === "missing" && (
            <p className="st is-off">
              <Icon name="minus-circle" />
              Not installed
            </p>
          )}
          {state === "downloading" && (
            <p className="st is-on">
              <Icon name="download" />
              Downloading
            </p>
          )}
          {state === "embedding" && (
            <p className="st is-on">
              <Icon name="refresh" />
              Preparing passages
            </p>
          )}
          {state === "ready" && (
            <p className="st is-on">
              <Icon name="check-circle" />
              Ready
            </p>
          )}
        </div>
        <div className="acts">
          {state === "missing" && (
            <button
              className="btn btn-sm"
              type="button"
              disabled={busy}
              onClick={() => setAsking(true)}
              {...(runtimeMissing
                ? {
                    "aria-disabled": true,
                    title: unavailableBecause("the runtime that reads the model is not installed"),
                  }
                : {})}
            >
              <Icon name="download" />
              Download…
            </button>
          )}
          {state === "downloading" && (
            <button
              className="btn btn-ghost btn-icon btn-sm"
              type="button"
              aria-label="Cancel download"
              title="Cancel download"
              onClick={() => void stop(downloading)}
            >
              <Icon name="x" />
            </button>
          )}
          {state === "ready" && (
            <button
              className="btn btn-sm btn-ghost"
              type="button"
              {...unavailable("Removing the model has no server method")}
            >
              Remove
            </button>
          )}
        </div>
      </div>
      {failure !== undefined && (
        <p className="meta" role="alert">
          {failure}
        </p>
      )}
      {asking && state === "missing" && (
        <aside className="callout is-tight" aria-label="Download consent">
          <Icon name="globe" />
          <div className="grow">
            <p>
              This downloads <b>118 MB</b> from huggingface.co. Nothing from your library is sent;
              the file is only fetched. After that it works offline. Embedding the {sources} sources
              takes about 10 minutes on this computer and you can keep working meanwhile.
            </p>
            <div className="dialog-actions idx-consent-actions">
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                onClick={() => setAsking(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-sm btn-primary"
                type="button"
                disabled={busy}
                onClick={() => void download()}
              >
                <Icon name="download" />
                Download and prepare
              </button>
            </div>
          </div>
        </aside>
      )}
      {state === "downloading" && (
        <div className="idx-prog">
          <div className="tool-prog">
            <span
              className="progress"
              role="progressbar"
              aria-label="Model download"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pull}
            >
              <span style={{ width: `${pull}%` }} />
            </span>
            <span className="tnum">{pull}%</span>
          </div>
          <p className="meta">
            Downloading the model · {mb(fetched)} of {expected > 0 ? mb(expected) : 118} MB
          </p>
        </div>
      )}
      {state === "embedding" && (
        <div className="idx-prog">
          <div className="tool-prog">
            <span
              className="progress"
              role="progressbar"
              aria-label="Preparing passages"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pace}
            >
              <span style={{ width: `${pace}%` }} />
            </span>
            <span className="tnum">{pace}%</span>
            {preparing !== undefined && (
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={() => void stop(preparing)}
              >
                Cancel
              </button>
            )}
          </div>
          <p className="meta">
            Preparing {done.toLocaleString("en")} of {total.toLocaleString("en")} passages. Search
            keeps working: passages not prepared yet are matched by words only, and an answer says
            so.
          </p>
        </div>
      )}
      {state === "ready" && (
        <p className="meta idx-prog">
          All {chunks.toLocaleString("en")} passages are prepared. New sources are prepared a few
          minutes after they are imported.
        </p>
      )}
    </div>
  );
}

export function Tools() {
  const inventory = useRequest("settings.tools", {});
  const index = useRequest("settings.index", {});
  const { values, busy, set } = useSettings();
  return (
    <>
      <Head title="Tools and packages">
        Programs installed once for the whole app. Packages for a particular project live in its{" "}
        <a role="link" {...unavailable("Environment management has no settings view")}>
          environments
        </a>
        .
      </Head>
      <Section
        title="Installed and available"
        description="Installs go into the app’s data folder without administrator rights."
        action={
          <button
            className="btn btn-sm"
            type="button"
            {...unavailable("Toolchain updates have no server method")}
          >
            <Icon name="refresh" />
            Check for updates
          </button>
        }
      >
        <div className="tbl">
          <table className="table tall settings-tools" aria-label="Tools and packages">
            <colgroup>
              <col className="tool-name" />
              <col className="tool-state" />
              <col className="tool-version" />
              <col className="tool-version" />
              <col className="tool-license" />
              <col className="tool-source" />
              <col />
            </colgroup>
            <thead>
              <tr>
                {["Tool", "State", "Version", "Size", "Licence", "Source", "Actions"].map((h) => (
                  <th scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {["Writing", "Kernels", "Extraction", "Viewers"].map((group) => (
              <tbody key={group}>
                <tr className="tool-group">
                  <td colSpan={7} className="grp">
                    {group}
                  </td>
                </tr>
                {tools
                  .filter((t) => t[0] === group)
                  .map((t) => (
                    <tr key={t[1]}>
                      <td>
                        <span className="cell-title">{t[1]}</span>
                        <span className="sub">{t[2]}</span>
                      </td>
                      <td>
                        <span className="st is-off">
                          <Icon name="clock" />
                          Not yet available
                        </span>
                      </td>
                      <td>Unknown</td>
                      <td>Unknown</td>
                      <td className="lic">{t[3]}</td>
                      <td className="muted">{t[4]}</td>
                      <td className="r">
                        <div className="acts">
                          {(t[1] === "texlab"
                            ? ["Update", "Remove"]
                            : [
                                  "TeX distribution: Tectonic",
                                  "LTeX+",
                                  "ipykernel",
                                  "IRkernel",
                                  "HDF5 and NetCDF",
                                ].includes(t[1])
                              ? ["Remove"]
                              : t[1] === "GROBID"
                                ? ["Cancel"]
                                : ["Install"]
                          ).map((action) => (
                            <button
                              className={`btn btn-sm${action === "Remove" || action === "Cancel" ? " btn-ghost" : ""}`}
                              key={action}
                              type="button"
                              aria-label={action === "Cancel" ? "Cancel GROBID install" : undefined}
                              {...unavailable(
                                "Tool installation and inventory have no server method",
                              )}
                            >
                              {action === "Install" ? (
                                <Icon name="download" />
                              ) : action === "Update" ? (
                                <Icon name="refresh" />
                              ) : action === "Cancel" ? (
                                <Icon name="x" />
                              ) : null}
                              {action !== "Cancel" && action}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            ))}
          </table>
        </div>
        <aside className="callout is-tight" aria-label="Licence note">
          <Icon name="info" />
          <p>
            <strong>GPL tools run as separate processes.</strong> texlab and Pandoc are installed by
            you, into a managed environment. They are never bundled with the app, and the app does
            not link to them. The core viewers (text, PDF, image, CSV and Markdown) ship with the
            app.
          </p>
        </aside>
      </Section>
      <Section
        title="Package sources"
        description="Where tools and environment packages are downloaded from. Each host must also be on the network allowlist under Permissions and sandbox."
      >
        <ul className="rows card" aria-label="Package sources">
          {[
            [
              "packages.condaForge",
              "conda-forge",
              "Python, R, TeX and most tools · conda.anaconda.org",
            ],
            [
              "packages.juliaForge",
              "julia-forge",
              "Julia, repackaged from the official binary, unmodified · conda.anaconda.org/julia-forge",
            ],
            ["packages.pypi", "PyPI", "Python packages that are not on conda-forge · pypi.org"],
            [
              "packages.cranBioconductor",
              "CRAN and Bioconductor",
              "R packages · cran.r-project.org · bioconductor.org · Off in the defaults",
            ],
          ].map(([key, label, description]) => (
            <li key={key}>
              <div className="grow">
                <p className="row-title">
                  {label}
                  {values[key!]?.overridden && <span className="tag tag-over">overridden</span>}
                </p>
                <p className="meta">{description}</p>
              </div>
              <Toggle
                label={`Use ${label}`}
                checked={values[key!]?.value === true}
                disabled={busy}
                onChange={() => void set(key!, values[key!]?.value !== true)}
              />
            </li>
          ))}
        </ul>
        <form
          className="card set-row note"
          onSubmit={(e) => {
            e.preventDefault();
            void set(
              "packages.mirror",
              new FormData(e.currentTarget).get("mirror")?.toString() ?? "",
            );
          }}
        >
          <div>
            <p className="row-title">Use an internal mirror</p>
            <p className="meta">
              For networks that block public package hosts. Downloads go through your mirror
              instead. Leave it empty to use the sources above.
            </p>
          </div>
          <div className="ctl">
            <label className="sr-only" htmlFor="mirror">
              Mirror address
            </label>
            <input
              className="input"
              id="mirror"
              name="mirror"
              type="url"
              placeholder="https://mirror.example.org/conda"
              autoComplete="off"
              defaultValue={String(values["packages.mirror"]?.value ?? "")}
            />
            <button
              className="btn btn-sm"
              type="button"
              {...unavailable("Mirror testing has no server method")}
            >
              Test
            </button>
            <button className="btn btn-sm" type="submit" disabled={busy}>
              Save
            </button>
          </div>
        </form>
      </Section>
      <NotebookKernel />
      <NotebookPermissions />
      <Section
        title="Search index"
        description="What the agent searches when it retrieves passages from your library and ledger. Coverage is also shown where results are used: in the Library and in the agent’s answers."
      >
        <SearchIndex index={index} />
      </Section>
      <Section
        title="Disk use"
        action={
          <button
            className="btn btn-sm"
            type="button"
            {...unavailable("Cache cleanup has no server method")}
          >
            <Icon name="trash" />
            Clean caches…
          </button>
        }
      >
        <div className="card">
          <Unavailable title="Disk use">
            {inventory.data?.reason ?? "No toolchain disk inventory exists."}
          </Unavailable>
          <p className="meta">
            Cleaning caches will remove downloaded package archives, not environments or tools.
          </p>
        </div>
      </Section>
    </>
  );
}
