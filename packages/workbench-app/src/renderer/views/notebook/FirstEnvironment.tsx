import { EnvironmentForm } from "../environments/EnvironmentForm";
import { suggestedName } from "./envname";

/** What a notebook shows when there is no environment (notebook-first-use.html). */
export function FirstEnvironment({
  project,
  onNotNow,
}: {
  project: string | undefined;
  onNotNow(): void;
}) {
  return (
    <div className="nb-scroll">
      <EnvironmentForm
        title="Create an environment to run this notebook?"
        note="This notebook has no environment yet. Choose the packages you need. Nothing is downloaded until you confirm."
        footnote="Installs with pixi into the app data folder. No administrator rights needed. You can create more environments later; this one stays the default."
        initialName={suggestedName(project)}
        initialMakeDefault
        cancelLabel="Not now"
        onCancel={onNotNow}
      />
    </div>
  );
}
