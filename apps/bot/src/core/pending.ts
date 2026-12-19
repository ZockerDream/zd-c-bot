import { randomBytes } from "node:crypto";

/** Kurzlebige Rückfragen (Bestätigung bei Kick, Bann, Löschen). Gehen bei einem Neustart verloren, dann gilt „abgelaufen“. */
const store = new Map<string, { expires: number; data: unknown }>();
const TTL_MS = 2 * 60 * 1000;

export function putPending<T>(data: T): string {
  const now = Date.now();
  for (const [k, v] of store) if (v.expires < now) store.delete(k);
  const nonce = randomBytes(6).toString("hex");
  store.set(nonce, { expires: now + TTL_MS, data });
  return nonce;
}

export function takePending<T>(nonce: string): T | null {
  const entry = store.get(nonce);
  if (!entry) return null;
  store.delete(nonce);
  return entry.expires >= Date.now() ? (entry.data as T) : null;
}
