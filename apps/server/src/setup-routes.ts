import type { ProblemResponse } from "@layeryard/core";
import type { FastifyInstance, FastifyReply } from "fastify";
import { ConfigError, SaveRefused } from "./config.ts";
import { Problem, type Setup } from "./setup.ts";

export function setupRoutes(app: FastifyInstance, setup: Setup): void {
  // A form on another site can post text, but it cannot post JSON without asking first.
  app.removeContentTypeParser("text/plain");
  const parseJson = app.getDefaultJsonParser("error", "error");
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser<string>("application/json", { parseAs: "string" }, (request, body, done) => {
    // Some clients name the type on a DELETE that has no body.
    if (body === "") done(null, undefined);
    else parseJson(request, body, done);
  });

  app.setErrorHandler((error, request, reply) => {
    const { status, ...problem } = explain(error);
    if (status === 500 && !(error instanceof ConfigError)) request.log.error(error);
    return reply.code(status).send(problem);
  });

  app.get("/api/setup", async () => setup.read());

  app.post("/api/setup/check", async (request, reply) => setup.check(request.body, goneSignal(reply)));

  app.post("/api/setup/printers", async (request, reply) => reply.code(201).send(await setup.add(request.body)));

  app.patch<{ Params: { id: string } }>("/api/setup/printers/:id", async (request) =>
    setup.change(request.params.id, request.body),
  );

  app.delete<{ Params: { id: string } }>("/api/setup/printers/:id", async (request, reply) => {
    await setup.remove(request.params.id);
    return reply.code(204).send();
  });
}

/** Words for every error. The original message is kept only where it was written for the owner. */
function explain(error: unknown): { status: number } & ProblemResponse {
  if (error instanceof Problem) {
    return { status: error.status, error: error.message, ...(error.fields ? { fields: error.fields } : {}) };
  }
  if (error instanceof SaveRefused) return { status: 409, error: error.message };
  if (error instanceof ConfigError) return { status: 500, error: error.message };
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  if (status === 415) return { status, error: "Send the printer's settings as JSON" };
  if (typeof status === "number" && status >= 400 && status < 500) {
    return { status, error: "LayerYard could not read this request" };
  }
  return { status: 500, error: "Something went wrong in LayerYard. Its log has the details." };
}

/** Aborts when the client leaves before it got its answer. */
function goneSignal(reply: FastifyReply): AbortSignal {
  const gone = new AbortController();
  reply.raw.once("close", () => {
    if (!reply.raw.writableEnded) gone.abort();
  });
  return gone.signal;
}
