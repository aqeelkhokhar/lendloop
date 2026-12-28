/**
 * HMAC-SHA256 request signing, used in both directions between Convex and n8n.
 *
 * signature = hex(HMAC(secret, `${timestamp}.${METHOD}.${path}.${body}`))
 *
 * Method and path are part of the message so that a signature captured on one
 * endpoint is useless on another. The timestamp limits how long it can be replayed.
 */
export const MAX_SKEW_MS = 5 * 60 * 1000;

const encoder = new TextEncoder();

async function importKey(secret: string, usage: "sign" | "verify") {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function message(ts: string, method: string, path: string, body: string) {
  return encoder.encode(`${ts}.${method.toUpperCase()}.${path}.${body}`);
}

export async function sign(
  secret: string,
  timestamp: string,
  method: string,
  path: string,
  body: string,
): Promise<string> {
  const key = await importKey(secret, "sign");
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    message(timestamp, method, path, body),
  );
  return [...new Uint8Array(mac)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function verify(
  secret: string,
  headers: { timestamp: string | null; signature: string | null },
  method: string,
  path: string,
  body: string,
  now = Date.now(),
): Promise<boolean> {
  const { timestamp, signature } = headers;
  if (!timestamp || !signature) return false;
  if (!/^\d{13}$/.test(timestamp) || !/^[0-9a-f]{64}$/.test(signature))
    return false;
  if (Math.abs(now - Number(timestamp)) > MAX_SKEW_MS) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, (h) =>
    parseInt(h, 16),
  );
  const key = await importKey(secret, "verify");
  // subtle.verify compares in constant time.
  return await crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    message(timestamp, method, path, body),
  );
}
