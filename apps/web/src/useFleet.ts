import { useEffect, useReducer, useState } from "react";
import { type Link, nextLink } from "./link.ts";
import { listen } from "./socket.ts";

/** A phone that was asleep can hold a dead socket that still looks open. */
const ASLEEP = 20_000;

export function useFleet(): Link {
  const [link, dispatch] = useReducer(nextLink, { kind: "connecting" });

  useEffect(() => {
    const url = new URL("/api/fleet", location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const connection = listen(url, dispatch);

    let hiddenAt: number | null = null;
    const onVisibility = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null && Date.now() - hiddenAt > ASLEEP) {
        connection.reconnect();
      }
    };

    window.addEventListener("online", connection.reconnect);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", connection.reconnect);
      document.removeEventListener("visibilitychange", onVisibility);
      connection.stop();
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
