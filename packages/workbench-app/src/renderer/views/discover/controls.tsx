import { Reason } from "../../ui/AgentModel";
import { Icon } from "../../ui/Icon";

/** A group of buttons of which one is on (`.seg`). */
export function Segment<T extends string>({
  label,
  values,
  value,
  onChange,
}: {
  label: string;
  values: readonly { readonly value: T; readonly label: string; readonly count?: number }[];
  value: T;
  onChange(value: T): void;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the mockup specifies segmented div groups
    <div className="seg" role="group" aria-label={label}>
      {values.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && (
            <>
              {" "}
              <span className="n">{option.count}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

export function Notice({ error }: { error: string | undefined }) {
  return error === undefined ? null : (
    <p className="notice is-error" role="alert">
      <Icon name="alert" />
      <Reason text={error} />
    </p>
  );
}
