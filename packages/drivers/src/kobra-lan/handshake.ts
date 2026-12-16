// Adapted from FarolPrint, GPL-3.0, packages/kobra-protocol/src/credentials.ts. The signature, the decryption and the
// 19002 code are from there. The web request, the checks on what comes back and the messages are LayerYard's own.
import { createDecipheriv, createHash, randomInt } from "node:crypto";
import { request } from "node:http";
import { createSecureContext } from "node:tls";
import { z } from "zod";
import { type JsonObject, looseNumber, looseObject, looseText, parseJsonObject } from "../shared/loose.ts";
import { type Ended, networkReason } from "../shared/reconnect.ts";
import { WEB_CALLS } from "./requests.ts";

/** Old printer keys are shorter than OpenSSL allows by default. */
export const printerCiphers = "DEFAULT:@SECLEVEL=0";

// These two become part of a topic, where "/", "+" and "#" have a meaning of their own.
const topicPart = z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^[\w.-]+$/));

const Login = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
  deviceId: topicPart,
  modeId: topicPart,
  devicecrt: looseText,
  devicepk: looseText,
});

export type KobraLogin = {
  username: string;
  password: string;
  deviceId: string;
  modeId: string;
  certificate: { cert: string; key: string } | null;
};

/** Carries words for the owner. */
export class HandshakeFailed extends Error {
  readonly ended: Ended;
  constructor(ended: Ended) {
    super(ended.reason);
    this.ended = ended;
  }
}

const lanModeHint =
  "Turn on LAN mode on the printer's screen, under Settings, Network. That disconnects the printer from Anycubic's cloud.";

export const portHint = `Check that this is the Kobra's address. If it is, ${lanModeHint.charAt(0).toLowerCase()}${lanModeHint.slice(1)}`;

const notUnderstood: Ended = {
  reason: "The printer answered in a way LayerYard does not understand. Its firmware may be newer than this driver.",
  retry: "later",
};

export async function fetchLogin(args: {
  host: string;
  port: number;
  timeoutMs: number;
  signal: AbortSignal;
}): Promise<KobraLogin> {
  const info = await callPrinter("info", {}, args);
  const token = looseText.parse(info.token);
  if (!token || token.length < 32) {
    throw new HandshakeFailed({ reason: `The printer is there but gives no local access. ${lanModeHint}`, retry: "later" });
  }

  const ts = String(Date.now());
  const nonce = randomNonce();
  const answer = await callPrinter("login", { ts, nonce, sign: signature(token, ts, nonce), did: "random" }, args);
  const code = looseNumber.parse(answer.code);
  if (code === 19002) {
    throw new HandshakeFailed({
      reason: "The printer says too many programs are connected. Close Anycubic Slicer Next and other programs that use it.",
      retry: "later",
    });
  }
  if (code !== null && code !== 200) {
    throw new HandshakeFailed({ reason: `The printer refused to let LayerYard in (code ${code}).`, retry: "later" });
  }

  const sealed = looseObject.parse(answer.data);
  const login = Login.safeParse(unseal(looseText.parse(sealed.info), token.slice(16, 32), looseText.parse(sealed.token)));
  if (!login.success) throw new HandshakeFailed(notUnderstood);
  const { devicecrt, devicepk, ...rest } = login.data;
  return { ...rest, certificate: usableCertificate(devicecrt, devicepk) };
}

const md5 = (text: string): string => createHash("md5").update(text).digest("hex");

export const signature = (token: string, ts: string, nonce: string): string => md5(md5(token.slice(0, 16)) + ts + nonce);

function randomNonce(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 6 }, () => letters[randomInt(letters.length)]).join("");
}

function unseal(sealed: string | null, key: string, iv: string | null): JsonObject | null {
  if (!sealed || !iv) return null;
  try {
    const decipher = createDecipheriv("aes-128-cbc", Buffer.from(key), Buffer.from(iv));
    return parseJsonObject(Buffer.concat([decipher.update(Buffer.from(sealed, "base64")), decipher.final()]).toString());
  } catch {
    return null;
  }
}

/** The printer's own client certificate, which Anycubic's program logs in with. A Kobra 4 also accepts none. */
function usableCertificate(cert: string | null, key: string | null): KobraLogin["certificate"] {
  if (!cert || !key) return null;
  try {
    createSecureContext({ cert, key, ciphers: printerCiphers });
    return { cert, key };
  } catch {
    return null;
  }
}

/** The only place this driver makes a web request. */
export function callPrinter(
  name: keyof typeof WEB_CALLS,
  query: Record<string, string>,
  { host, port, timeoutMs, signal }: { host: string; port: number; timeoutMs: number; signal: AbortSignal },
): Promise<JsonObject> {
  if (!Object.hasOwn(WEB_CALLS, name)) throw new Error(`LayerYard only reads, so it does not call ${name}`);
  const { method, path } = WEB_CALLS[name];
  const search = new URLSearchParams(query).toString();
  return new Promise((resolve, reject) => {
    const unreachable = (error: unknown) =>
      reject(new HandshakeFailed({ reason: networkReason(error, { host, port, portHint }), retry: "soon" }));
    const call = request(
      {
        host,
        port,
        method,
        path: search ? `${path}?${search}` : path,
        agent: false,
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("error", unreachable);
        response.on("data", (part: string) => {
          text += part;
          if (text.length > 1_000_000) response.destroy(new Error("Too long"));
        });
        response.on("end", () => {
          const body = parseJsonObject(text);
          if (response.statusCode === 200 && body) resolve(body);
          else reject(new HandshakeFailed(notUnderstood));
        });
      },
    );
    call.on("error", unreachable);
    call.end();
  });
}
