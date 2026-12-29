import { Reason } from "../../ui/AgentModel";
import { Failure } from "../../ui/Failure";

export function Notice({ error }: { error: string | undefined }) {
  return error === undefined ? null : (
    <Failure>
      <Reason text={error} />
    </Failure>
  );
}
