// biome-ignore-all lint/style/noNonNullAssertion: indexes are checked by the surrounding length guards
import { useRequest } from "../../bridge/bridge";
import { Icon } from "../../ui/Icon";
import { Unavailable, unavailable } from "../../ui/Unavailable";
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
      <Section
        title="Search index"
        description="What the agent searches when it retrieves passages from your library and ledger. Coverage is also shown where results are used: in the Library and in the agent’s answers."
      >
        <div className="card">
          <Unavailable title="Search index">
            {index.data?.reason ??
              index.error ??
              "Retrieval index management and coverage are not yet available in the workbench."}
          </Unavailable>
          <p className="meta">
            Full text · Abstract only · Not indexed: coverage unknown. The index is derived;
            rebuilding loses nothing.
          </p>
          <button
            className="btn btn-sm btn-ghost"
            type="button"
            {...unavailable("Retrieval index rebuild has no implementation")}
          >
            <Icon name="refresh" />
            Rebuild
          </button>
        </div>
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
