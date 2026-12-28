import { type Signal } from "@preact/signals";

export default function Segmented<T extends number | string>({
  value,
  options,
  label,
  class: extra,
}: {
  value: Signal<T>;
  options: { value: T; label: string }[];
  label: string;
  class?: string;
}) {
  return (
    <div class={extra ? `segmented ${extra}` : "segmented"} role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          role="radio"
          aria-checked={value.value === option.value}
          class={option.value === value.value ? "is-selected" : ""}
          onClick={() => (value.value = option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
