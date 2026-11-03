import { useState } from "react";
import { Icon } from "../../ui/Icon";
import { type Location, nameOf, SHARES, type Share } from "./types";

export interface PathRow {
  id: string;
  name: string;
  detail: string;
  readOnly: boolean;
  share: Share;
}

export function ResolutionPathEditor({
  rows,
  candidates,
  dirty,
  saving,
  onMove,
  onReadOnly,
  onShare,
  onAdd,
  onRemove,
  onSave,
}: {
  rows: readonly PathRow[];
  candidates: readonly Location[];
  dirty: boolean;
  saving: boolean;
  onMove(index: number, by: -1 | 1): void;
  onReadOnly(id: string, readOnly: boolean): void;
  onShare(id: string, share: Share): void;
  onAdd(id: string): void;
  onRemove(id: string): void;
  onSave(): void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <section className="mgr-sec path-pane" aria-labelledby="path-title">
      <div className="mgr-head">
        <h2 id="path-title">This project reads, in order</h2>
        <span className="chip" title="Access control is not built yet">
          <Icon name="info" />
          Sharing is recorded, not enforced
        </span>
      </div>
      <ol className="path-list" aria-labelledby="path-title">
        {rows.map((row, index) => (
          <li className="path-row" key={row.id}>
            <span className="grip" aria-hidden="true" title="Reordering is by the Move buttons">
              <Icon name="grip" />
            </span>
            <span className="pos" aria-hidden="true">
              {index + 1}
            </span>
            <span className="path-name">
              <b id={`path-${row.id}`}>{row.name}</b>
              <span className="meta">{row.detail}</span>
            </span>
            <span className="ro">
              <span id={`ro-${row.id}`}>Read-only</span>
              <button
                className="switch"
                type="button"
                role="switch"
                aria-checked={row.readOnly}
                aria-labelledby={`ro-${row.id} path-${row.id}`}
                onClick={() => onReadOnly(row.id, !row.readOnly)}
              />
              <span className="lock">
                <Icon name={row.readOnly ? "lock" : "lock-open"} />
                {row.readOnly ? "On" : "Off"}
              </span>
            </span>
            <span className="share">
              <label htmlFor={`share-${row.id}`}>Share</label>
              <select
                className="select"
                id={`share-${row.id}`}
                aria-label={`Share ${row.name}`}
                value={row.share}
                onChange={(event) => onShare(row.id, event.target.value as Share)}
              >
                {SHARES.map((share) => (
                  <option key={share} value={share}>
                    {share}
                  </option>
                ))}
              </select>
            </span>
            <span className="moves">
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={`Move ${row.name} up`}
                title="Move up"
                disabled={index === 0}
                onClick={() => onMove(index, -1)}
              >
                <Icon name="chevron-up" />
              </button>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={`Move ${row.name} down`}
                title="Move down"
                disabled={index === rows.length - 1}
                onClick={() => onMove(index, 1)}
              >
                <Icon name="chevron-down" />
              </button>
              <button
                className="btn btn-ghost btn-icon btn-sm"
                type="button"
                aria-label={`Remove ${row.name} from this project`}
                title="Remove from this project"
                onClick={() => onRemove(row.id)}
              >
                <Icon name="x" />
              </button>
            </span>
          </li>
        ))}
      </ol>
      <div className="add-path">
        <button
          className="btn btn-sm"
          type="button"
          aria-expanded={adding}
          aria-controls="add-list"
          disabled={candidates.length === 0}
          onClick={() => setAdding((open) => !open)}
        >
          <Icon name="plus" />
          Add a library to the path
        </button>
        <div className="add-list" id="add-list">
          {candidates.length === 0 ? (
            <span className="meta">Every registered library is in this path.</span>
          ) : (
            adding &&
            candidates.map((location, index) => (
              <span className="add-item" key={location.id}>
                <span className="meta">
                  {index === 0 && "Not in this path: "}
                  <b>{nameOf(location)}</b> · {location.sourceCount ?? "—"} sources
                </span>
                <button
                  className="btn btn-sm"
                  type="button"
                  aria-label={`Add ${nameOf(location)} to the path`}
                  onClick={() => onAdd(location.id)}
                >
                  Add
                </button>
              </span>
            ))
          )}
        </div>
      </div>
      <p className="precedence">
        When the same work is in two libraries, the higher one is listed first; nothing is merged.
      </p>
      <div className="path-foot">
        <p className="mgr-note">
          <Icon name="info" />
          <span>
            Saving writes this project’s <code>libraries.json</code>. It is your edit, so it asks
            for no confirmation.
          </span>
        </p>
        <button
          className="btn btn-primary"
          type="button"
          disabled={!dirty || saving}
          onClick={onSave}
        >
          <Icon name="check" />
          Save path
        </button>
      </div>
    </section>
  );
}
