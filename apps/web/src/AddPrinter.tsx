import { type CatalogId, type PrinterSetup, catalog } from "@layeryard/core";
import { useEffect, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CheckResult } from "./CheckResult.tsx";
import { Dialog } from "./Dialog.tsx";
import { FieldInput, focusFirstError } from "./FieldInput.tsx";
import {
  type FormEvent as FormChange,
  brands,
  catalogEntries,
  emptyForm,
  fieldsOf,
  nextForm,
  readNewPrinter,
  suggestName,
} from "./printerForm.ts";
import type { SetupApi } from "./setup.ts";

type Props = {
  api: SetupApi;
  /** Names already in use, so the suggested one is not a double. */
  taken: string[];
  onAdded: (printer: PrinterSetup) => void;
  onClosed: () => void;
};

export function AddPrinter(props: Props) {
  return (
    <Dialog title="Add a printer" onClosed={props.onClosed}>
      {(close) => <AddForm {...props} close={close} />}
    </Dialog>
  );
}

function AddForm({ api, taken, onAdded, close }: Props & { close: () => void }) {
  const [form, dispatch] = useReducer(nextForm, emptyForm);
  const element = useRef<HTMLFormElement>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const { brand, catalogId, step } = form;

  useEffect(() => {
    if (step.kind !== "checking") return;
    const stop = new AbortController();
    void api.check(step.printer, stop.signal).then((answer) => {
      if (stop.signal.aborted) return;
      if (answer.ok) dispatch({ kind: "checked", result: answer.value });
      else tell({ kind: "refused", problem: answer.problem });
    });
    return () => stop.abort();
  }, [api, step]);

  // The outcome comes below the fields, which can be out of sight in a low window.
  useEffect(() => {
    if (step.kind === "checking" || step.kind === "checked") outcome.current?.scrollIntoView({ block: "nearest" });
  }, [step.kind]);

  /** Shows the errors before looking for the first one to focus. */
  function tell(event: FormChange) {
    flushSync(() => dispatch(event));
    outcome.current?.scrollIntoView({ block: "nearest" });
    focusFirstError(element.current);
  }

  function read(id: CatalogId) {
    const draft = readNewPrinter(id, form.values);
    if (draft.ok) return draft.value;
    tell({ kind: "invalid", errors: draft.errors });
    return null;
  }

  function check(id: CatalogId) {
    const printer = read(id);
    if (printer) dispatch({ kind: "check", printer });
  }

  async function save(id: CatalogId) {
    const printer = read(id);
    if (!printer) return;
    dispatch({ kind: "save" });
    const answer = await api.add(printer);
    if (answer.ok) {
      close();
      onAdded(answer.value);
    } else {
      tell({ kind: "refused", problem: answer.problem });
    }
  }

  return (
    <form
      ref={element}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (catalogId && step.kind !== "checking" && step.kind !== "saving") void save(catalogId);
      }}
    >
      <Choice
        legend="Brand"
        options={brands.map((name) => ({ value: name, label: name }))}
        chosen={brand}
        onChoose={(value) => dispatch({ kind: "brand", brand: value })}
      />
      {brand && (
        <Choice
          legend="Model"
          options={catalogEntries.filter((entry) => entry.brand === brand).map(({ id, model }) => ({ value: id, label: model }))}
          chosen={catalogId}
          onChoose={(id) => dispatch({ kind: "model", catalogId: id, name: suggestName(catalog[id].model, taken) })}
        />
      )}
      {catalogId && (
        <>
          {catalog[catalogId].before && <p className="before">{catalog[catalogId].before}</p>}
          {fieldsOf(catalogId).map((field) => (
            <FieldInput
              key={field}
              field={field}
              values={form.values}
              errors={form.errors}
              onType={(name, value) => dispatch({ kind: "type", field: name, value })}
            />
          ))}
        </>
      )}
      <div ref={outcome} className="outcome">
        {step.kind === "checking" && <Checking />}
        <div role="status">{step.kind === "checked" && <CheckResult result={step.result} />}</div>
        <div role="alert">{form.problem && <p className="problem">{form.problem}</p>}</div>
      </div>
      <footer>
        {catalogId && (
          <button
            type="button"
            className="button footer-first"
            disabled={step.kind === "saving"}
            onClick={() => (step.kind === "checking" ? dispatch({ kind: "stop" }) : check(catalogId))}
          >
            {step.kind === "checking" ? "Stop checking" : "Check connection"}
          </button>
        )}
        <button type="button" className="button button-plain" onClick={close}>
          Cancel
        </button>
        <button className="button button-main" disabled={!catalogId || step.kind === "checking" || step.kind === "saving"}>
          {step.kind === "saving" ? "Adding" : "Add printer"}
        </button>
      </footer>
    </form>
  );
}

type ChoiceProps<T extends string> = {
  legend: string;
  options: { value: T; label: string }[];
  chosen: T | null;
  onChoose: (value: T) => void;
};

function Choice<T extends string>({ legend, options, chosen, onChoose }: ChoiceProps<T>) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="options">
        {options.map(({ value, label }) => (
          <label key={value}>
            <input type="radio" name={legend} value={value} checked={value === chosen} onChange={() => onChoose(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The server gives up after about 15 seconds. */
const LONGEST = 15;

function Checking() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((count) => count + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="checking">
      <span role="status">Asking the printer. This can take {LONGEST} seconds.</span>{" "}
      <span className="checking-time" aria-hidden="true">
        {seconds < 1 ? "" : `${seconds} s so far.`}
      </span>
    </p>
  );
}
