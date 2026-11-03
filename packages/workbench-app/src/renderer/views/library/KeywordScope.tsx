import { Icon } from "../../ui/Icon";

export type KeywordScopeValue = "library" | "project";

/**
 * "Show keywords from: All in <library> N | In project N" (docs/design/mockups/keyword-scope.js, ADR-0038): one control
 * for every view that shows keywords. The project's keywords are the selected ones plus the cited ones.
 */
export function KeywordScope({
  library,
  total,
  inProject,
  value,
  onChange,
}: {
  library: string;
  total: number | undefined;
  inProject: number | undefined;
  value: KeywordScopeValue;
  onChange(value: KeywordScopeValue): void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup draws this group as a div with role=group; a fieldset would restyle it
    <div className="seg" id="kt-scope" role="group" aria-label="Show keywords from">
      <button type="button" aria-pressed={value === "library"} onClick={() => onChange("library")}>
        All in {library}
        {total !== undefined && (
          <>
            {" "}
            <span className="tnum">{total}</span>
          </>
        )}
      </button>
      <button type="button" aria-pressed={value === "project"} onClick={() => onChange("project")}>
        <Icon name="pin" />
        In project
        {inProject !== undefined && (
          <>
            {" "}
            <span className="tnum">{inProject}</span>
          </>
        )}
      </button>
    </div>
  );
}
