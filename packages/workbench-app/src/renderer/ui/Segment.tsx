/** A group of buttons of which one is on (`.seg`), or none while nothing was said. */
export function Segment<T extends string>({
  label,
  values,
  value,
  onChange,
}: {
  label: string;
  values: readonly { readonly value: T; readonly label: string; readonly count?: number }[];
  value: T | undefined;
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
