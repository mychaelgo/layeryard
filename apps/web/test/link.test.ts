import { expect, test } from "vitest";
import { type Link, nextLink, retryDelay } from "../src/link.ts";
import { idle } from "./printers.ts";

const fleet = (...names: string[]) => JSON.stringify({ kind: "fleet", printers: names.map(idle) });
const message = (data: unknown, at = 1) => ({ kind: "message", data, at }) as const;
const closed = (at: number) => ({ kind: "closed", at }) as const;
const run = (...events: Parameters<typeof nextLink>[1][]) =>
  events.reduce<Link>(nextLink, { kind: "connecting" });

test("a readable message replaces the whole fleet", () => {
  const link = run(message(fleet("A", "B")), message(fleet("C")));
  expect(link).toMatchObject({ kind: "live", printers: [{ name: "C" }] });
});

test("a lost connection keeps the fleet and the time it was lost, through every failed retry", () => {
  const link = run(message(fleet("A")), closed(100), closed(200), closed(300));
  expect(link).toMatchObject({ kind: "lost", printers: [{ name: "A" }], since: 100 });
});

test("a message after a loss is live again", () => {
  expect(run(message(fleet("A")), closed(100), message(fleet("A")))).toMatchObject({ kind: "live" });
});

test.each([["not json"], [JSON.stringify({ kind: "fleet", printers: [{ id: "x" }] })], [new Blob()]])(
  "a message it cannot read does not wipe what it knows",
  (bad) => {
    expect(run(message(fleet("A")), message(bad, 50))).toMatchObject({
      kind: "lost",
      why: "unreadable",
      since: 50,
      printers: [{ name: "A" }],
    });
    expect(run(message(bad))).toEqual({ kind: "unreachable", why: "unreadable" });
  },
);

test("a server that never answers is not shown as an empty fleet", () => {
  expect(run(closed(1))).toEqual({ kind: "unreachable", why: "closed" });
});

test("retries slow down to ten seconds", () => {
  expect([0, 1, 2, 10].map(retryDelay)).toEqual([500, 1000, 2000, 10_000]);
});
