import type { Printer } from "@layeryard/core";
import { expect, test } from "vitest";
import { answerText, wordsFor } from "../src/words.ts";
import { MINUTE, NOW, ZONE, doing, failed, finished, idle, job, offline, paused, plain, printer, printing, report } from "./printers.ts";

const read = (subject: Printer) => {
  const words = wordsFor(subject, NOW, ZONE);
  return { ...words, detail: plain(words.detail), time: plain(words.time), left: plain(words.left) };
};

test("printing", () => {
  expect(read(printing("U1", 72))).toMatchObject({
    status: "Printing",
    detail: "Layer 112 of 240",
    time: "Free at 14:20",
    left: "1 h 12 min left",
    need: null,
  });
});

test("a job with no layer count falls back to a percentage", () => {
  const subject = doing("U1", { kind: "printing", job: job({ layer: null, progressPct: 58.9 }) });
  expect(read(subject).detail).toBe("58% printed");
});

test("an unknown time is said, not left blank", () => {
  expect(read(printing("U1", null)).time).toBe("Finish not known");
});

test("preparing names only what is still heating", () => {
  const heating = { kind: "preparing", job: job() } as const;
  expect(read(printer("U1", { report: report(heating, { bed: { current: 41.4, target: 60 } }) })).detail).toBe(
    "Heating, bed 41 of 60 °C",
  );
  expect(read(doing("U1", heating)).detail).toBe("Getting ready");
});

test("a paused printer gives time left but no finish time, because nobody knows when it resumes", () => {
  expect(read(paused("U1"))).toMatchObject({ status: "Paused", time: "1 h 12 min left", left: undefined });
});

test("a reason from a driver is tidied into a sentence, with what to do at the machine", () => {
  const pausedBy = (reason: string) => read(doing("U1", { kind: "paused", reason, job: job() })).need;
  expect(pausedBy("filament ran out in slot 2")).toEqual({
    what: "Filament ran out in slot 2.",
    action: "Load more, then resume the job on the printer's screen.",
  });
  expect(pausedBy("First layer problem")?.action).toBe("Check the printer, then resume the job on its screen.");
});

test("every printer that needs a person says what to do", () => {
  for (const subject of [paused("A"), failed("B"), finished("C"), offline("D")]) {
    expect(read(subject).need?.action).toBeTruthy();
  }
});

test("a reason that already says what to do is left to speak for itself", () => {
  const subject = { ...offline("U1"), connection: { kind: "offline", since: "2026-12-16T06:00:00Z", reason: "It has no local access. Turn on LAN mode." } } as const;
  expect(read(subject).need).toEqual({ what: "It has no local access. Turn on LAN mode.", action: null });
});

test("an offline printer says how old its last report is and does not promise a finish", () => {
  const last = report({ kind: "printing", job: job() });
  const gone = { ...offline("U1", last), reportedAt: new Date(NOW - 25 * MINUTE).toISOString() };
  expect(read(gone)).toMatchObject({
    status: "Offline",
    detail: "Layer 112 of 240, last report 25 min ago",
    time: "Due at 13:55",
    left: undefined,
  });
  const longGone = { ...gone, reportedAt: new Date(NOW - 100 * MINUTE).toISOString() };
  expect(read(longGone).time).toBe("Was due at 12:40");
});

test("an offline printer that was idle is not called free", () => {
  expect(read(offline("U1", report({ kind: "idle" }))).time).toBeUndefined();
  expect(read(idle("U1")).time).toBe("Free now");
});

test("a printer that has not reported is never called idle", () => {
  expect(read(printer("U1")).status).toBe("Connected");
  expect(read(printer("U1", { connection: { kind: "connecting" } })).status).toBe("Connecting");
});

test("an offline printer that never reported points at its settings", () => {
  expect(read(offline("U1")).need?.action).toContain("Printers page");
});

test("what a checked printer answered", () => {
  const answerOf = (subject: Printer) => subject.report && answerText(subject.report);
  expect(answerOf(idle("U1"))).toBe("Nothing is printing.");
  expect(answerOf(printing("U1", 72))).toBe("Cable clip x24. Layer 112 of 240.");
  expect(answerOf(failed("U1"))).toBe("Nozzle jam.");
});
