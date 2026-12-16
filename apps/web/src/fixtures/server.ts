import {
  type CheckResponse,
  type NewPrinter,
  type Printer,
  PrinterId,
  type PrinterReport,
  type PrinterSetup,
  type SetupResponse,
  catalog,
} from "@layeryard/core";
import { catalogEntries } from "../printerForm.ts";
import type { Answer, SetupApi } from "../setup.ts";
import { type Scene, everyState } from "./fleet.ts";

/** The address typed into the dialog decides how the pretend server answers. */
export const ADDRESSES = {
  "192.0.2.10": "A check passes, with a job running",
  "192.0.2.50": "A check fails, adding still works",
  "192.0.2.60": "A check gets no answer for 15 seconds",
  "192.0.2.70": "Everything is refused, and the address is named",
  "192.0.2.80": "Everything is refused without naming a field",
  "192.0.2.90": "The server does not answer at all",
} as const;

type State = { setup: SetupResponse; printers: Printer[] };

/** Holds a fleet in memory and answers as `/api/setup` would. Nothing leaves the page. */
export function pretendServer({ link, example = false }: Scene) {
  const printers = "printers" in link ? link.printers : [];
  let state: State = { printers, setup: { example, printers: printers.map(example ? simulatedSetup : setupOf) } };
  const listeners = new Set<() => void>();
  const become = (next: State) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const api: SetupApi = {
    read: async () => ({ ok: true, value: state.setup }),
    check: async (printer, signal) => {
      await wait(printer.host === "192.0.2.60" ? 15_000 : 1_200, signal);
      return refusalOf(printer.host) ?? { ok: true, value: checkOf(printer) };
    },
    add: async (printer) => {
      await wait(500);
      const refusal = refusalOf(printer.host);
      if (refusal) return refusal;
      const added = addedSetup(printer, state.setup.printers.length);
      const kept: State = state.setup.example ? { printers: [], setup: { example: false, printers: [] } } : state;
      become({
        setup: { example: false, printers: [...kept.setup.printers, added] },
        printers: [
          ...kept.printers,
          { id: added.id, name: added.name, model: added.model, connection: { kind: "connecting" }, report: null, reportedAt: null },
        ],
      });
      return { ok: true, value: added };
    },
    change: async (id, change) => {
      await wait(500);
      const refusal = refusalOf(change.host);
      if (refusal) return refusal;
      const renamed = <T extends { id: PrinterId; name: string }>(each: T): T =>
        each.id === id ? { ...each, name: change.name ?? each.name } : each;
      become({
        setup: {
          example: state.setup.example,
          printers: state.setup.printers.map((each) =>
            each.id === id ? { ...renamed(each), host: change.host ?? each.host } : each,
          ),
        },
        printers: state.printers.map(renamed),
      });
      return { ok: true, value: null };
    },
    remove: async (id) => {
      await wait(500);
      become({
        setup: { ...state.setup, printers: state.setup.printers.filter((each) => each.id !== id) },
        printers: state.printers.filter((each) => each.id !== id),
      });
      return { ok: true, value: null };
    },
  };

  return {
    api,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    printers: () => state.printers,
    /** Moves every running job on by `layers`, as a message from a real printer would. */
    advance: (layers: number) => become({ ...state, printers: state.printers.map((each) => advanced(each, layers)) }),
  };
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function refusalOf(host: string | undefined): (Answer<never> & { ok: false }) | null {
  switch (host) {
    case "192.0.2.70":
      return {
        ok: false,
        problem: { error: "This printer was not saved.", fields: { host: "Another printer already uses this address." } },
      };
    case "192.0.2.80":
      return { ok: false, problem: { error: "The settings file could not be written. Check that the disk is not full." } };
    case "192.0.2.90":
      return {
        ok: false,
        problem: { error: "The server is not answering. Check that LayerYard is running on its computer, then try again." },
      };
    default:
      return null;
  }
}

function checkOf({ host, catalogId }: NewPrinter): CheckResponse {
  if (host === "192.0.2.50") return { kind: "failed", reason: `No answer from ${host}. Check the address, and that the printer is on` };
  if (host === "192.0.2.60") return { kind: "failed", reason: `${host} did not answer within 15 seconds` };
  const { brand, model } = catalog[catalogId];
  const same = everyState.flatMap(({ printers }) => printers).filter((each) => each.model === `${brand} ${model}`);
  const wanted: PrinterReport["activity"]["kind"] = host === "192.0.2.10" ? "printing" : "idle";
  // The fullest first, because that is the hardest to show.
  const reports = same.flatMap(({ report }) => report ?? []).sort((a, b) => b.feeders.length - a.feeders.length);
  const report = reports.find(({ activity }) => activity.kind === wanted) ?? reports[0];
  return report ? { kind: "ok", report } : { kind: "failed", reason: "There is no sample for this model" };
}

const SERIAL_ENDING = "0001";

/** The example printers are simulated, so they have no address and are not from the catalog. */
const simulatedSetup = ({ id, name, model }: Printer): PrinterSetup => ({
  id,
  name,
  catalogId: null,
  model,
  host: null,
  serialEnding: null,
});

function setupOf({ id, name, model }: Printer, index: number): PrinterSetup {
  const entry = catalogEntries.find((each) => `${each.brand} ${each.model}` === model);
  return {
    id,
    name,
    catalogId: entry?.id ?? null,
    model,
    host: `192.0.2.${11 + index}`,
    serialEnding: entry?.driver === "bambu-lan" ? SERIAL_ENDING : null,
  };
}

function addedSetup({ catalogId, name, host }: NewPrinter, index: number): PrinterSetup {
  const { brand, model, driver } = catalog[catalogId];
  return {
    id: PrinterId.parse(`added-${index + 1}`),
    name,
    catalogId,
    model: `${brand} ${model}`,
    host,
    serialEnding: driver === "bambu-lan" ? SERIAL_ENDING : null,
  };
}

function advanced(printer: Printer, layers: number): Printer {
  const { report } = printer;
  if (report?.activity.kind !== "printing" || !report.activity.job.layer) return printer;
  const { job } = report.activity;
  const { current, total } = report.activity.job.layer;
  const layer = { current: Math.min(total, current + layers), total };
  return { ...printer, report: { ...report, activity: { kind: "printing", job: { ...job, layer } } } };
}
