import { type CatalogId, type PrinterSetup, PrinterId, catalog } from "@layeryard/core";
import { describe, expect, test } from "vitest";
import {
  type Form,
  type FormEvent,
  type Values,
  catalogEntries,
  editableFieldsOf,
  emptyForm,
  fieldsOf,
  nextForm,
  readChange,
  readNewPrinter,
  suggestName,
} from "../src/printerForm.ts";

const needsCode = catalogEntries.find(({ id }) => fieldsOf(id).includes("accessCode"));
const needsAddressOnly = catalogEntries.find(({ id }) => fieldsOf(id).length === 2);
if (!needsCode || !needsAddressOnly) throw new Error("The catalog lost a kind of printer");

/** Made from parts, so it never looks like a real code. */
const sampleCode = ["1234", "5678"].join("");
const filled: Values = { name: "Left", host: "192.0.2.10", accessCode: sampleCode, serial: "TEST-SERIAL-0001" };

test("every model in the catalog can be filled in and sent", () => {
  for (const id of Object.keys(catalog) as CatalogId[]) {
    const draft = readNewPrinter(id, filled);
    expect(draft.ok && Object.keys(draft.value).sort()).toEqual(["catalogId", ...fieldsOf(id)].sort());
  }
});

describe("field errors", () => {
  test("name each field that is missing and leave out the ones the model does not have", () => {
    const empty = { name: " ", host: "", accessCode: "", serial: "" };
    const code = readNewPrinter(needsCode.id, empty);
    expect(code.ok ? null : Object.keys(code.errors).sort()).toEqual(["accessCode", "host", "name", "serial"]);
    const address = readNewPrinter(needsAddressOnly.id, empty);
    expect(address.ok ? null : address.errors).toEqual({ name: "Enter a name.", host: "Enter the printer address." });
  });

  test("explain an address that is a link, and a name that is too long", () => {
    const draft = readNewPrinter(needsAddressOnly.id, { ...filled, host: "http://192.0.2.10/", name: "x".repeat(61) });
    expect(draft.ok ? null : draft.errors).toEqual({
      host: expect.stringMatching(/^Enter only the address/),
      name: "Use 60 characters or fewer.",
    });
  });
});

describe("a change", () => {
  const saved: PrinterSetup = {
    id: PrinterId.parse("left"),
    name: "Left",
    catalogId: needsCode.id,
    model: "Any",
    host: "192.0.2.10",
    serialEnding: "0001",
  };
  const asSaved: Values = { name: "Left", host: "192.0.2.10", accessCode: "", serial: "" };

  test("holds only what changed, so an empty code keeps the saved one", () => {
    expect(readChange(saved, asSaved)).toEqual({ ok: true, value: {} });
    expect(readChange(saved, { ...asSaved, host: " 192.0.2.11 " })).toEqual({ ok: true, value: { host: "192.0.2.11" } });
  });

  test("cannot clear the name or the address", () => {
    const change = readChange(saved, { ...asSaved, name: "", host: "" });
    expect(change.ok ? null : change.errors).toEqual({ name: "Enter a name.", host: "Enter the printer address." });
  });

  test("offers a printer outside the catalog only what it has", () => {
    expect(editableFieldsOf({ ...saved, catalogId: null })).toEqual(["name", "host"]);
    expect(editableFieldsOf({ ...saved, catalogId: null, host: null })).toEqual(["name"]);
  });
});

describe("the form", () => {
  const run = (...events: FormEvent[]) => events.reduce<Form>(nextForm, emptyForm);
  const passed: FormEvent = { kind: "checked", result: { kind: "failed", reason: "No answer" } };

  test("drops the result of a check when the connection details change, and keeps it when the name does", () => {
    expect(run(passed, { kind: "type", field: "name", value: "Right" }).step.kind).toBe("checked");
    expect(run(passed, { kind: "type", field: "host", value: "192.0.2.11" }).step.kind).toBe("editing");
  });

  test("puts a refusal on the fields it names and keeps what was typed", () => {
    const form = run(
      { kind: "type", field: "host", value: "192.0.2.70" },
      { kind: "save" },
      { kind: "refused", problem: { error: "Not saved.", fields: { host: "In use.", other: "Unknown." } } },
    );
    expect(form).toMatchObject({ step: { kind: "editing" }, problem: "Not saved.", errors: { host: "In use." } });
    expect(form.errors).not.toHaveProperty("other");
    expect(form.values.host).toBe("192.0.2.70");
  });

  test("says a refusal once when the field and the request get the same words", () => {
    const form = run({ kind: "refused", problem: { error: "Left uses this address", fields: { host: "Left uses this address" } } });
    expect([form.problem, form.errors.host]).toEqual([null, "Left uses this address."]);
  });

  test("forgets the model when the brand changes", () => {
    const form = run(
      { kind: "brand", brand: needsCode.brand },
      { kind: "model", catalogId: needsCode.id, name: needsCode.model },
      { kind: "brand", brand: needsAddressOnly.brand },
    );
    expect(form.catalogId).toBeNull();
  });
});

test("a suggested name is never a double", () => {
  expect(suggestName("X", [])).toBe("X");
  expect(suggestName("X", ["x", "X 2"])).toBe("X 3");
});
