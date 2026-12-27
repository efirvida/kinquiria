import { Reason } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";

export function Notice({ error }: { error: string | undefined }) {
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      <Reason text={error} />
    </p>
  );
}
