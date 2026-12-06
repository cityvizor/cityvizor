import { useId } from "react";

export function FilterPills({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string; accessibleLabel?: string }[];
  onChange: (value: string) => void;
}) {
  const name = useId();
  return (
    <div className="filter-group">
      <fieldset className="quick-pills">
        <legend className="sr-only">{label}</legend>
        {options.map((option) => (
          <label key={option.value} className="filter-pill">
            <input
              type="radio"
              aria-label={option.accessibleLabel ?? option.label}
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
