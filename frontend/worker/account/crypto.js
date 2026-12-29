// Random codes, hashes, and the short-lived ticket that tells a room who somebody is.
const text = new TextEncoder();

export function toBase64Url(bytes) {
  let raw = '';
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function fromBase64Url(code) {
  const raw = atob(String(code).replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const randomCode = (bytes) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256 = async (value) => toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(value))));

const TICKET_MS = 60_000;

// Rooms run on another address than the page, where the login cookie does not go. The page fetches a ticket and hands it
// over. Its key comes from the Google secret, so there is only one secret to look after.
function ticketKey(env) {
  const secret = env.GOOGLE_CLIENT_SECRET || (import.meta.env?.DEV ? 'only-on-this-computer' : '');
  if (!secret) throw new Error('no secret');
  return crypto.subtle.importKey('raw', text.encode(`room-ticket:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** n and a: name and character, only for the list of friends. */
export async function makeTicket(env, { u, p, n, a, room, client }, now = Date.now()) {
  const body = toBase64Url(text.encode(JSON.stringify({ u, p, n, a, r: room, c: client, e: now + TICKET_MS })));
  const mark = await crypto.subtle.sign('HMAC', await ticketKey(env), text.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(mark))}`;
}

/** { u, p, n?, a? } when the ticket is real, fresh and meant for this seat in this room, otherwise null. */
export async function readTicket(env, ticket, { room, client }, now = Date.now()) {
  try {
    if (typeof ticket !== 'string' || ticket.length > 1000) return null;
    const [body, mark] = ticket.split('.');
    if (!(await crypto.subtle.verify('HMAC', await ticketKey(env), fromBase64Url(mark), text.encode(body)))) return null;
    const t = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    if (t.r !== room || t.c !== client || !(t.e > now)) return null;
    return t.n === undefined ? { u: t.u, p: t.p } : { u: t.u, p: t.p, n: t.n, a: t.a };
  } catch {
    return null;
  }
}
