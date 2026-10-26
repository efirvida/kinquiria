import { Icon } from "../../ui/Icon";
import { NotYetAvailable, StatusLabel } from "../../ui/StatusLabel";
import type { SameWorkGroup } from "./types";

type Rec = SameWorkGroup["records"][number];

const FIELDS: { label: string; differs: string; value(record: Rec): string | undefined }[] = [
  { label: "Title", differs: "title", value: (record) => record.title },
  { label: "First author", differs: "authors", value: (record) => record.firstAuthor },
  { label: "Year", differs: "year", value: (record) => record.year?.toString() },
  { label: "Venue", differs: "venue", value: (record) => record.venue },
];

function Group({
  group,
  index,
  count,
  onOpen,
}: {
  group: SameWorkGroup;
  index: number;
  count: number;
  onOpen(ref: string): void;
}) {
  return (
    <section className="mgr-sec" aria-labelledby={`same-${index}`}>
      <div className="mgr-head">
        <h2 id={`same-${index}`}>
          DOI <code>{group.doi}</code>
        </h2>
        <span className="meta tnum">
          Group {index + 1} of {count}
        </span>
      </div>
      <div className="tbl">
        <table
          className="table cmp"
          aria-label={`Records of the work with DOI ${group.doi}, side by side`}
        >
          <thead>
            <tr>
              <th scope="col">Field</th>
              {group.records.map((record) => (
                <th scope="col" key={record.qualifiedRef}>
                  <span className="cmp-lib">
                    <span
                      className="chip lib-chip"
                      title={`${record.libraryName} · id ${record.libraryId}`}
                    >
                      <Icon name="library" />
                      {record.libraryName}
                    </span>
                    <code className="id">{record.qualifiedRef}</code>
                  </span>
                </th>
              ))}
              <th scope="col">Compare</th>
            </tr>
          </thead>
          <tbody>
            {FIELDS.map((field) => {
              const differs = group.differs.includes(field.differs);
              return (
                <tr key={field.label}>
                  <th scope="row">{field.label}</th>
                  {group.records.map((record) => (
                    <td className={differs ? "is-diff-cell" : undefined} key={record.qualifiedRef}>
                      {field.value(record) ?? <span className="muted">not recorded</span>}
                    </td>
                  ))}
                  <td>
                    {differs ? (
                      <span className="diff-mark">
                        <Icon name="not-equal" />
                        differs
                      </span>
                    ) : (
                      <span className="same-mark">
                        <Icon name="check" />
                        same
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
            <tr>
              <th scope="row">Actions</th>
              {group.records.map((record) => (
                <td key={record.qualifiedRef}>
                  <div className="cmp-actions">
                    <button
                      className="btn btn-sm"
                      type="button"
                      onClick={() => onOpen(record.qualifiedRef)}
                    >
                      <Icon name="external" />
                      Open {record.qualifiedRef}
                    </button>
                    <div className="na">
                      <button className="btn btn-sm" type="button" disabled>
                        Copy into another library…
                      </button>
                      <NotYetAvailable />
                    </div>
                  </div>
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function SameWork({
  groups,
  error,
  onOpen,
}: {
  groups: readonly SameWorkGroup[] | undefined;
  error: string | undefined;
  onOpen(ref: string): void;
}) {
  return (
    <>
      <div className="mgr-head">
        <h1>Same work in several libraries</h1>
        {groups !== undefined && (
          <span className="meta tnum">
            {groups.length} {groups.length === 1 ? "group" : "groups"}
          </span>
        )}
      </div>
      <p className="mgr-note">
        <Icon name="info" />
        <span>
          Groups are found by a shared identifier, here the DOI. Each library keeps its own record.
          Nothing is merged, and there is no merge action.
        </span>
      </p>
      {error !== undefined && (
        <p className="notice is-error" role="alert">
          <Icon name="alert" />
          {error}
        </p>
      )}
      {groups?.length === 0 && (
        <StatusLabel tone="off" icon="info">
          No work is in more than one library of this path.
        </StatusLabel>
      )}
      {groups?.map((group, index) => (
        <Group key={group.doi} group={group} index={index} count={groups.length} onOpen={onOpen} />
      ))}
      <p className="mgr-note">
        <Icon name="info" />
        <span>
          A copy would create a new source in the target library, with provenance <i>copied from</i>{" "}
          the original. It is never a link and never a merge. The library operation it needs is not
          built yet.
        </span>
      </p>
    </>
  );
}
