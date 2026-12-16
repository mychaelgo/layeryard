import type { PrinterSetup } from "@layeryard/core";
import { useReducer, useRef } from "react";
import { flushSync } from "react-dom";
import { Dialog } from "./Dialog.tsx";
import { FieldInput, focusFirstError } from "./FieldInput.tsx";
import { type Field, type FormEvent as FormChange, editableFieldsOf, emptyForm, nextForm, readChange } from "./printerForm.ts";
import type { SetupApi } from "./setup.ts";

type Props = { api: SetupApi; printer: PrinterSetup; onChanged: () => void; onClosed: () => void };

export function EditPrinter(props: Props) {
  return (
    <Dialog title={`Edit ${props.printer.name}`} onClosed={props.onClosed}>
      {(close) => <EditForm {...props} close={close} />}
    </Dialog>
  );
}

function EditForm({ api, printer, onChanged, close }: Props & { close: () => void }) {
  const [form, dispatch] = useReducer(nextForm, {
    ...emptyForm,
    values: { ...emptyForm.values, name: printer.name, host: printer.host ?? "" },
  });
  const element = useRef<HTMLFormElement>(null);
  const saving = form.step.kind === "saving";

  function tell(event: FormChange) {
    flushSync(() => dispatch(event));
    focusFirstError(element.current);
  }

  async function save() {
    const change = readChange(printer, form.values);
    if (!change.ok) return tell({ kind: "invalid", errors: change.errors });
    if (Object.keys(change.value).length === 0) return close();
    dispatch({ kind: "save" });
    const answer = await api.change(printer.id, change.value);
    if (!answer.ok) return tell({ kind: "refused", problem: answer.problem });
    close();
    onChanged();
  }

  return (
    <form
      ref={element}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving) void save();
      }}
    >
      <p className="before">{printer.model}</p>
      {editableFieldsOf(printer).map((field) => (
        <FieldInput
          key={field}
          field={field}
          values={form.values}
          errors={form.errors}
          hint={keepHint(field, printer)}
          onType={(name, value) => dispatch({ kind: "type", field: name, value })}
        />
      ))}
      <div role="alert">{form.problem && <p className="problem">{form.problem}</p>}</div>
      <footer>
        <button type="button" className="button button-plain" onClick={close}>
          Cancel
        </button>
        <button className="button button-main" disabled={saving}>
          {saving ? "Saving" : "Save changes"}
        </button>
      </footer>
    </form>
  );
}

/** Saved codes never come back from the server, so an empty field has to mean "as it was". */
function keepHint(field: Field, { serialEnding }: PrinterSetup): string | undefined {
  if (field === "accessCode") return "Leave empty to keep the saved code.";
  if (field !== "serial") return undefined;
  return serialEnding
    ? `The saved one ends in ${serialEnding}. Leave empty to keep it.`
    : "Leave empty to keep the saved number.";
}
