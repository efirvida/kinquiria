import { useLingui } from "@lingui/react/macro";
import { EnvironmentForm } from "../environments/EnvironmentForm";
import { suggestedName } from "../notebook/envname";

/** What Analysis shows before the project has an environment (notebook-first-use.html). */
export function FirstEnvironment({
  project,
  onNotNow,
}: {
  project: string | undefined;
  onNotNow(): void;
}) {
  const { t } = useLingui();
  return (
    <div className="env-scroll">
      <div className="first-env-screen">
        <EnvironmentForm
          title={t`Create an environment to run code`}
          note={t`An environment is Python or R with the packages your analysis needs. This project has none yet. Nothing is downloaded until you press Create.`}
          initialName={suggestedName(project)}
          cancelLabel={t`Not now`}
          onCancel={onNotNow}
        />
      </div>
    </div>
  );
}
