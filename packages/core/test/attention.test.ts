import { expect, test } from "vitest";
import { Config, Printer, attentionFor } from "../src/index.ts";

const idle = Printer.parse({
  id: "u1",
  name: "U1",
  model: "Snapmaker U1",
  connection: { kind: "online" },
  reportedAt: null,
  report: null,
});

test("a printer with no report yet needs nothing", () => {
  expect(attentionFor(idle)).toBeNull();
});

test("an unreachable printer needs a person", () => {
  const offline: Printer = {
    ...idle,
    connection: { kind: "offline", since: "2026-12-16T08:00:00Z", reason: "No answer from 192.0.2.9" },
  };
  expect(attentionFor(offline)).toEqual({ kind: "offline", reason: "No answer from 192.0.2.9" });
});

test("config rejects two printers with one id", () => {
  const printer = { id: "a", name: "A", driver: "simulated", model: "u1" };
  expect(Config.safeParse({ printers: [printer, printer] }).success).toBe(false);
});
