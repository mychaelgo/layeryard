import type { Printer } from "@layeryard/core";
import { expect, test } from "vitest";
import { wordsFor } from "../src/words.ts";
import { MINUTE, NOW, ZONE, doing, idle, job, offline, paused, plain, printer, printing, report } from "./printers.ts";

const read = (subject: Printer) => {
  const { need, detail, time } = wordsFor(subject, NOW, ZONE);
  return { label: need?.label, what: need?.what, detail: plain(detail), main: plain(time?.main), sub: plain(time?.sub) };
};

test("printing", () => {
  expect(read(printing("U1", 72))).toMatchObject({
    label: undefined,
    detail: "Layer 112 of 240",
    main: "Free at 14:20",
    sub: "1 h 12 min left",
  });
});

test("a job with no layer count falls back to a percentage", () => {
  const subject = doing("U1", { kind: "printing", job: job({ layer: null, progressPct: 58.9 }) });
  expect(read(subject).detail).toBe("58% printed");
});

test("an unknown time is said, not left blank", () => {
  expect(read(printing("U1", null)).main).toBe("Finish not known");
});

test("preparing names only what is still heating", () => {
  const heating = { kind: "preparing", job: job() } as const;
  expect(read(printer("U1", { report: report(heating, { bed: { current: 41.4, target: 60 } }) })).detail).toBe(
    "Getting ready, bed 41 of 60 °C",
  );
  expect(read(doing("U1", heating)).detail).toBe("Getting ready");
});

test("a paused printer gives time left but no finish time, because nobody knows when it resumes", () => {
  expect(read(paused("U1"))).toMatchObject({ label: "Paused", main: "1 h 12 min left", sub: "once it resumes" });
});

test("a reason from a driver is tidied into a sentence", () => {
  const subject = doing("U1", { kind: "paused", reason: "filament ran out in slot 2", job: job() });
  expect(read(subject).what).toBe("Filament ran out in slot 2.");
});

test("an offline printer says how old its last report is and does not promise a finish", () => {
  const last = report({ kind: "printing", job: job() });
  const gone = { ...offline("U1", last), reportedAt: new Date(NOW - 25 * MINUTE).toISOString() };
  expect(read(gone)).toMatchObject({
    label: "Offline",
    detail: "Layer 112 of 240, last report 25 min ago",
    main: "Due at 13:55",
    sub: "if it kept printing",
  });
  const longGone = { ...gone, reportedAt: new Date(NOW - 100 * MINUTE).toISOString() };
  expect(read(longGone).main).toBe("Was due at 12:40");
});

test("an offline printer that was idle is not called free", () => {
  expect(read(offline("U1", report({ kind: "idle" }))).main).toBeUndefined();
  expect(read(idle("U1")).main).toBe("Free now");
});

test("an offline printer that never reported points at its settings", () => {
  expect(wordsFor(offline("U1"), NOW, ZONE).need?.action).toContain("layeryard.config.json");
});
