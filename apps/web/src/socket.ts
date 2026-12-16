import { type LinkEvent, SILENCE, retryDelay } from "./link.ts";

export type Connection = { reconnect: () => void; stop: () => void };

/** Keeps one socket open, replaces it when it closes or goes silent, and says what it hears. */
export function listen(url: string | URL, tell: (event: LinkEvent) => void): Connection {
  let socket: WebSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let heardAt: number | null = null;

  const expectWord = () => {
    clearTimeout(silence);
    silence = setTimeout(() => {
      tell({ kind: "closed", at: heardAt ?? Date.now() });
      connect();
    }, SILENCE);
  };

  const connect = () => {
    clearTimeout(retry);
    const replaced = socket;
    const current = new WebSocket(url);
    socket = current;
    replaced?.close();
    expectWord();
    current.onmessage = (event) => {
      if (socket !== current) return;
      attempt = 0;
      heardAt = Date.now();
      expectWord();
      tell({ kind: "message", data: event.data, at: heardAt });
    };
    current.onclose = () => {
      if (socket !== current) return;
      clearTimeout(silence);
      tell({ kind: "closed", at: Date.now() });
      retry = setTimeout(connect, retryDelay(attempt));
      attempt += 1;
    };
  };

  connect();
  return {
    reconnect: connect,
    stop: () => {
      clearTimeout(retry);
      clearTimeout(silence);
      const open = socket;
      socket = null;
      open?.close();
    },
  };
}
