import { PrinterId } from "@layeryard/core";
import { afterEach, expect, test, vi } from "vitest";
import { setupApi } from "../src/setup.ts";

const answer = (status: number, body: string | null) =>
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
afterEach(() => vi.unstubAllGlobals());

const id = PrinterId.parse("left");
const errorOf = async (asked: Promise<Awaited<ReturnType<typeof setupApi.read | typeof setupApi.remove>>>) => {
  const result = await asked;
  return result.ok ? null : result.problem.error;
};

test("a list it can read", async () => {
  answer(200, JSON.stringify({ example: true, printers: [] }));
  expect(await setupApi.read()).toEqual({ ok: true, value: { example: true, printers: [] } });
});

test("a removal has no body", async () => {
  answer(204, null);
  expect(await setupApi.remove(id)).toEqual({ ok: true, value: null });
});

test("a refusal keeps the server's words and fields", async () => {
  answer(409, JSON.stringify({ error: "Not saved.", fields: { host: "In use." } }));
  expect(await setupApi.change(id, { name: "Left" })).toEqual({
    ok: false,
    problem: { error: "Not saved.", fields: { host: "In use." } },
  });
});

test("an answer it cannot read is not taken for a result", async () => {
  answer(200, JSON.stringify({ printers: "none" }));
  expect(await errorOf(setupApi.read())).toMatch(/cannot read/);
  answer(200, "<html>");
  expect(await errorOf(setupApi.read())).toMatch(/cannot read/);
  answer(502, "");
  expect(await errorOf(setupApi.read())).toMatch(/could not do that/);
});

test("no answer at all", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
  expect(await errorOf(setupApi.read())).toMatch(/not answering/);
});
