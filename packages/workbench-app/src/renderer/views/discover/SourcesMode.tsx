import { Icon } from "../../ui/Icon";
import { nameOf } from "../library/types";
import type { useSources } from "./useSources";

/** From imported sources: a file in the project and a writable library. The report is below, with the results. */
export function SourcesMode({ sources }: { sources: ReturnType<typeof useSources> }) {
  return (
    <section className="src" aria-label="Import a file of references">
      <dl className="form-grid">
        <dt id="src-file-label">File</dt>
        <dd>
          <div className="row">
            <input
              className="input"
              type="text"
              aria-labelledby="src-file-label"
              placeholder="refs.bib"
              value={sources.file}
              onChange={(event) => sources.setFile(event.target.value)}
            />
            {sources.canChoose && (
              <button className="btn" type="button" onClick={() => void sources.choose()}>
                <Icon name="folder-open" />
                Choose file…
              </button>
            )}
          </div>
          <p className="note">
            <Icon name="info" />
            <span>A .bib, RIS or CSL-JSON file inside the project.</span>
          </p>
        </dd>
        <dt id="src-dest-label">Destination library</dt>
        <dd>
          <div className="row">
            <select
              className="select"
              aria-labelledby="src-dest-label"
              value={sources.destination}
              onChange={(event) => sources.setDestination(event.target.value)}
            >
              {sources.destinations.map((location) => (
                <option key={location.id} value={location.id}>
                  {nameOf(location)}
                </option>
              ))}
            </select>
            <button
              className="btn btn-primary"
              type="button"
              disabled={!sources.canImport}
              onClick={() => void sources.run()}
            >
              <Icon name="download" />
              Import
            </button>
          </div>
          <p className="note">
            <Icon name="info" />
            <span>
              {sources.destinations.length === 0
                ? "No library in the path accepts imports."
                : "Read-only and missing libraries are not offered."}
            </span>
          </p>
        </dd>
      </dl>
      <div className="expand">
        <p className="note">
          <Icon name="lock" />
          <span>Expand by citations — needs a network grant</span>
        </p>
      </div>
    </section>
  );
}
