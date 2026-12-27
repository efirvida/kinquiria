import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { CarriedEnvironment } from "../environments/CarriedEnvironment";
import { EnvironmentForm } from "../environments/EnvironmentForm";
import { useEnvironments } from "../environments/making";
import { suggestedName } from "../notebook/envname";

/** What Analysis shows before the project has an environment here (notebook-first-use.html): the one it brings, or the form. */
export function FirstEnvironment({
  project,
  onNotNow,
}: {
  project: string | undefined;
  onNotNow(): void;
}) {
  const { t } = useLingui();
  const status = useEnvironments();
  const [choosing, setChoosing] = useState(false);
  const { carried, carriedProblem } = status.data ?? {};
  const brings = carried !== undefined || carriedProblem !== undefined;
  return (
    <div className="env-scroll">
      <div className="first-env-screen">
        {status.data === undefined && status.error === undefined ? null : brings && !choosing ? (
          <CarriedEnvironment
            status={status}
            onNotNow={onNotNow}
            onChoose={() => setChoosing(true)}
          />
        ) : (
          <EnvironmentForm
            title={t`Create an environment to run code`}
            note={t`An environment is Python or R with the packages your analysis needs. This project has none yet. Nothing is downloaded until you press Create.`}
            initialName={suggestedName(project)}
            cancelLabel={t`Not now`}
            onCancel={onNotNow}
          />
        )}
      </div>
    </div>
  );
}
