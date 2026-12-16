import { expect, test } from "vitest";
import { ago, atTime, duration, finishesAt } from "../src/time.ts";
import { MINUTE, NOW, ZONE, paused, plain, printer, printing, report, job } from "./printers.ts";

test("a clock time says which day when it is not today", () => {
  const at = (minutes: number) => plain(atTime(NOW + minutes * MINUTE, NOW, ZONE));
  expect(at(72)).toBe("at 14:20");
  expect(at(651)).toBe("at 23:59");
  expect(at(652)).toBe("tomorrow at 00:00");
  expect(at(2 * 24 * 60)).toBe("on Friday at 13:08");
  expect(at(8 * 24 * 60)).toBe("on 24 December at 13:08");
  expect(at(-14 * 60)).toBe("yesterday at 23:08");
});

test("durations", () => {
  const say = (minutes: number) => plain(duration(minutes * MINUTE));
  expect(say(0)).toBe("less than a minute");
  expect(say(0.9)).toBe("less than a minute");
  expect(say(1)).toBe("1 min");
  expect(say(59.6)).toBe("1 h");
  expect(say(72)).toBe("1 h 12 min");
  expect(say(1500)).toBe("25 h");
});

test("ages never run backwards when the clocks disagree", () => {
  expect(plain(ago(NOW - 4 * MINUTE, NOW))).toBe("4 min ago");
  expect(plain(ago(NOW + 4 * MINUTE, NOW))).toBe("less than a minute ago");
  expect(plain(ago(NOW - 3 * 24 * 60 * MINUTE, NOW))).toBe("3 days ago");
});

test("a finish time counts from the report, so it holds still while nothing arrives", () => {
  const stale = printer("U1", {
    report: report({ kind: "printing", job: job() }),
    reportedAt: new Date(NOW - 10 * MINUTE).toISOString(),
  });
  expect(finishesAt(stale)).toBe(NOW + 62 * MINUTE);
});

test("a job that is not moving has no finish time", () => {
  expect(finishesAt(paused("U1"))).toBeNull();
  expect(finishesAt(printing("U1", null))).toBeNull();
  expect(finishesAt(printer("U1"))).toBeNull();
});
