// Share links: a calculation or a team packed into the URL hash, so a link restores it on another
// device without accounts or a server. The hash never reaches the server, and the page removes it
// after reading it, so a reload goes back to the saved state (see docs/DECISIONS.md "Share links").
//
// Payloads are JSON in unpadded base64url. Pure and browser-safe (TextEncoder + btoa/atob).

export const SHARE_VERSION = 1;
// A share hash longer than this is refused when read, so a pasted wall of text can't stall the page.
export const MAX_SHARE_HASH_LENGTH = 8000;
export const TEAM_SHARE_KEY = "team";

export function encodeSharePayload(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeSharePayload(text) {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_SHARE_HASH_LENGTH) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
}

// "#calc=…" -> the decoded payload for `key`, or null when the hash holds no valid share.
export function readShareHash(hash, key) {
  const text = String(hash ?? "").replace(/^#/, "");
  const prefix = `${key}=`;
  if (!text.startsWith(prefix)) return null;
  const payload = decodeSharePayload(text.slice(prefix.length));
  return payload && typeof payload === "object" && payload.v === SHARE_VERSION ? payload : null;
}

// The page URL (no query, no hash) with the share in its hash.
export function shareUrl(href, key, payload) {
  const url = new URL(href);
  url.search = "";
  url.hash = `${key}=${encodeSharePayload({ v: SHARE_VERSION, ...payload })}`;
  return url.toString();
}

// The current URL without its hash, for history.replaceState after a share is read; null when
// the URL has no hash.
export function urlWithoutHash(href) {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (!url.hash) return null;
  return `${url.pathname}${url.search}`;
}

// My teams: a team is shared as its name and Showdown paste, the same text Copy paste gives.
export function teamSharePayload(team) {
  return {
    name: String(team?.name ?? ""),
    members: (team?.members ?? []).map((member) => String(member ?? "")),
  };
}

// The shared team as { name, paste }, or null when the payload isn't a team.
export function teamFromShare(payload) {
  if (!payload || !Array.isArray(payload.members)) return null;
  const members = payload.members.filter((member) => typeof member === "string" && member.trim());
  if (members.length === 0) return null;
  return {
    name: typeof payload.name === "string" ? payload.name.slice(0, 80) : "",
    paste: members.join("\n\n"),
  };
}
