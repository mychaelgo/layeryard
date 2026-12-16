import {
  CheckResponse,
  type NewPrinter,
  type PrinterChange,
  type PrinterId,
  PrinterSetup,
  ProblemResponse,
  SetupResponse,
} from "@layeryard/core";

export type Answer<T> = { ok: true; value: T } | { ok: false; problem: ProblemResponse };

/** Everything the interface asks of the server about its settings. */
export type SetupApi = {
  read: (signal?: AbortSignal) => Promise<Answer<SetupResponse>>;
  check: (printer: NewPrinter, signal: AbortSignal) => Promise<Answer<CheckResponse>>;
  add: (printer: NewPrinter) => Promise<Answer<PrinterSetup>>;
  change: (id: PrinterId, change: PrinterChange) => Promise<Answer<null>>;
  remove: (id: PrinterId) => Promise<Answer<null>>;
};

type Schema<T> = { safeParse: (data: unknown) => { success: true; data: T } | { success: false } };
type Request = { method?: string; body?: unknown; signal?: AbortSignal | undefined };

const failed = (error: string): { ok: false; problem: ProblemResponse } => ({ ok: false, problem: { error } });

export const setupApi: SetupApi = {
  read: (signal) => ask("", SetupResponse, { signal }),
  check: (printer, signal) => ask("/check", CheckResponse, { method: "POST", body: printer, signal }),
  add: (printer) => ask("/printers", PrinterSetup, { method: "POST", body: printer }),
  change: (id, change) => ask(`/printers/${id}`, null, { method: "PATCH", body: change }),
  remove: (id) => ask(`/printers/${id}`, null, { method: "DELETE" }),
};

/** `schema` is null when only success matters. */
async function ask<T>(path: string, schema: Schema<T>, request: Request): Promise<Answer<T>>;
async function ask(path: string, schema: null, request: Request): Promise<Answer<null>>;
async function ask<T>(path: string, schema: Schema<T> | null, { method = "GET", body, signal }: Request) {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(`/api/setup${path}`, {
      method,
      ...(body !== undefined && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      ...(signal && { signal }),
    });
    data = await response.text().then((text) => (text ? JSON.parse(text) : null));
  } catch (error) {
    return error instanceof SyntaxError
      ? failed("The server answered in a way this page cannot read. Reload the page, then try again.")
      : failed("The server is not answering. Check that LayerYard is running on its computer, then try again.");
  }
  if (!response.ok) {
    const problem = ProblemResponse.safeParse(data);
    return problem.success
      ? { ok: false, problem: problem.data }
      : failed("The server could not do that. Try again in a moment.");
  }
  if (schema === null) return { ok: true, value: null };
  const parsed = schema.safeParse(data);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : failed("The server answered in a way this page cannot read. Reload the page, then try again.");
}
