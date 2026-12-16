import { useEffect, useReducer, useState } from "react";
import { type Link, nextLink, retryDelay } from "./link.ts";

/** A phone that was asleep can hold a dead socket that still looks open. */
const ASLEEP = 20_000;

export function useFleet(): Link {
  const [link, dispatch] = useReducer(nextLink, { kind: "connecting" });

  useEffect(() => {
    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let hiddenAt: number | null = null;

    const connect = () => {
      clearTimeout(timer);
      const replaced = socket;
      const url = new URL("/api/fleet", location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const current = new WebSocket(url);
      socket = current;
      replaced?.close();
      current.onmessage = (event) => {
        if (socket !== current) return;
        attempt = 0;
        dispatch({ kind: "message", data: event.data, at: Date.now() });
      };
      current.onclose = () => {
        if (socket !== current) return;
        dispatch({ kind: "closed", at: Date.now() });
        timer = setTimeout(connect, retryDelay(attempt));
        attempt += 1;
      };
    };

    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null && Date.now() - hiddenAt > ASLEEP) {
        connect();
      }
    };

    connect();
    window.addEventListener("online", connect);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", connect);
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimeout(timer);
      const open = socket;
      socket = null;
      open?.close();
    };
  }, []);

  return link;
}

/** Moves often enough that "4 min ago" is never a minute wrong. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
