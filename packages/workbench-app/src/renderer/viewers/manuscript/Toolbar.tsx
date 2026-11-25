import { Icon } from "../../ui/Icon";
import type { Build } from "./build";

/** What the manuscript puts in the viewer's head beside Copy path: the mode switch and Build (files-manuscript.html). */
export function Toolbar({ build, onBuild }: { build: Build; onBuild(): void }) {
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the mockup draws the mode switch as a div with role="group" */}
      <div className="seg" role="group" aria-label="Mode">
        <button type="button" aria-pressed="true">
          <Icon name="file-code" size="sm" />
          Code
        </button>
        <button
          type="button"
          aria-pressed="false"
          aria-disabled="true"
          title="Visual mode comes later. Code is the only mode for now."
        >
          <Icon name="eye-off" size="sm" />
          Visual
        </button>
      </div>
      <button
        className="btn"
        type="button"
        title="Build PDF (latexmk)"
        disabled={build.state === "building"}
        onClick={onBuild}
      >
        <Icon name="hammer" />
        Build
      </button>
    </>
  );
}
