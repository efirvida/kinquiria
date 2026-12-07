import { Icon } from "../../ui/Icon";
import { type Build, toolbarOf } from "./build";

/** What the manuscript puts in the viewer's head beside Copy path: the mode switch and Build (files-manuscript.html, files-manuscript-build.html). */
export function Toolbar({ file, build, onBuild }: { file: string; build: Build; onBuild(): void }) {
  const button = toolbarOf(build, file);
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
        title={button.title}
        {...(button.disabled ? { "aria-disabled": true } : {})}
        onClick={button.disabled ? undefined : onBuild}
      >
        <Icon name="hammer" />
        Build
      </button>
    </>
  );
}
