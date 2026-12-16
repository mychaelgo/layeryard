import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LinkEvent } from "../src/link.ts";
import { listen } from "../src/socket.ts";

class FakeSocket {
  static opened: FakeSocket[] = [];
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  closed = false;
  constructor() {
    FakeSocket.opened.push(this);
  }
  close() {
    this.closed = true;
    this.onclose?.();
  }
}

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
  vi.stubGlobal("WebSocket", FakeSocket);
  FakeSocket.opened = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start() {
  const heard: LinkEvent[] = [];
  const connection = listen("ws://localhost", (event) => heard.push(event));
  return { heard, connection, last: () => FakeSocket.opened.at(-1) };
}

test("a message every 15 seconds keeps the socket", () => {
  const { heard, last, connection } = start();
  for (let count = 0; count < 10; count += 1) {
    last()?.onmessage?.({ data: "hello" });
    vi.advanceTimersByTime(15_000);
  }
  expect(FakeSocket.opened).toHaveLength(1);
  expect(heard.every(({ kind }) => kind === "message")).toBe(true);
  connection.stop();
});

test("40 silent seconds count as lost since the last message, and a new socket is tried", () => {
  const { heard, last, connection } = start();
  vi.advanceTimersByTime(5_000);
  last()?.onmessage?.({ data: "hello" });
  vi.advanceTimersByTime(39_999);
  expect(heard).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(heard).toEqual([expect.objectContaining({ kind: "message" }), { kind: "closed", at: 5_000 }]);
  expect(FakeSocket.opened.map(({ closed }) => closed)).toEqual([true, false]);
  connection.stop();
});

test("a closed socket is tried again, and a stopped one is not", () => {
  const { last, connection } = start();
  last()?.close();
  vi.advanceTimersByTime(500);
  expect(FakeSocket.opened).toHaveLength(2);
  connection.stop();
  vi.advanceTimersByTime(120_000);
  expect(FakeSocket.opened).toHaveLength(2);
});
