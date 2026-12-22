import { useId, useState } from 'preact/hooks';

interface NumberFieldProps {
  readonly label: string;
  readonly value: number | null;
  readonly onChange: (value: number) => void;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** Unit shown after the label. */
  readonly unit?: string;
  /** Reports any whole number the user types, even outside `min`–`max`, so the owner can explain what is wrong. */
  readonly reportOutOfRange?: boolean;
}

/**
 * A labelled number input that lets the user type freely ("5." or an empty box) and tells the owner about
 * complete numbers inside the range, or about any complete number when `reportOutOfRange` is set, so the owner
 * can say what is wrong with it. The box shows the owner's value again when it loses focus.
 */
export function NumberField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  reportOutOfRange,
}: NumberFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div class="primers-field">
      <label class="field-label" for={id}>
        {unit ? `${label} (${unit})` : label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={draft ?? (value === null ? '' : String(value))}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        {...(step === undefined ? {} : { step })}
        onInput={(event) => {
          const text = (event.currentTarget as HTMLInputElement).value;
          setDraft(text);
          const number = Number(text);
          const inRange = (min === undefined || number >= min) && (max === undefined || number <= max);
          if (text.trim() !== '' && Number.isFinite(number) && (inRange || reportOutOfRange))
            onChange(number);
        }}
        onBlur={() => setDraft(null)}
      />
    </div>
  );
}
