import { useId } from "react";
import { type Errors, type Field, type Values, labelOf } from "./printerForm.ts";

type Props = {
  field: Field;
  values: Values;
  errors: Errors;
  hint?: string | undefined;
  onType: (field: Field, value: string) => void;
};

export function FieldInput({ field, values, errors, hint, onType }: Props) {
  const id = useId();
  const error = errors[field];
  const notes = [hint && `${id}hint`, error && `${id}error`].filter(Boolean).join(" ");
  return (
    <div className="field">
      <label htmlFor={id}>{labelOf(field)}</label>
      <input
        id={id}
        name={field}
        value={values[field]}
        onChange={(event) => onType(field, event.target.value)}
        autoComplete="off"
        autoCapitalize={field === "name" ? "sentences" : "none"}
        autoCorrect="off"
        spellCheck={false}
        inputMode={field === "host" ? "url" : "text"}
        aria-invalid={error !== undefined}
        aria-describedby={notes || undefined}
      />
      {hint && (
        <p className="field-hint" id={`${id}hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}error`}>
          {error}
        </p>
      )}
    </div>
  );
}

/** Puts the cursor where the first thing to fix is. */
export function focusFirstError(form: HTMLFormElement | null) {
  form?.querySelector<HTMLInputElement>("[aria-invalid=true]")?.focus();
}
