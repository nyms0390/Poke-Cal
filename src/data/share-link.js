// Share links: a calculation or a team packed into the URL hash, so a link restores it on another
// device without accounts or a server. The hash never reaches the server, and the page removes it
// after reading it, so a reload goes back to the saved state (see docs/DECISIONS.md "Share links").
//
// Two encodings, both read forever so no link ever stops opening:
// - compact (written since 2026-12-13): "2." + base64url of the JSON with the long keys swapped
//   for SHARE_KEY_ALIASES codes, deflate-raw compressed (CompressionStream). About half as long.
// - plain (the first links): JSON in unpadded base64url. Still written where the browser has no
//   CompressionStream.
// Pure and browser-safe (TextEncoder, btoa/atob, CompressionStream).

export const SHARE_VERSION = 1;
// A share hash longer than this is refused when read, so a pasted wall of text can't stall the page.
export const MAX_SHARE_HASH_LENGTH = 8000;
// A compact link inflating past this many bytes is refused (a tiny link can't expand into megabytes).
export const MAX_SHARE_JSON_BYTES = 64 * 1024;
export const TEAM_SHARE_KEY = "team";
const COMPACT_PREFIX = "2.";

// Long payload keys and their short codes in compact links. Codes must stay unique and never
// change meaning (old links keep them); add new keys with new codes. Keys not listed pass through.
export const SHARE_KEY_ALIASES = Object.freeze({
  // Battle (src/ui/battle-share.js) and the 2v2 turn (src/ui/battle-2v2-state.js)
  attacker: "a", defender: "d", field: "f", slots: "sl", actions: "ac",
  ownLeft: "oL", ownRight: "oR", foeLeft: "fL", foeRight: "fR", move: "mv", target: "tg",
  pokemon: "p", ability: "b", item: "i", nature: "n", sp: "s", stages: "t", status: "st",
  currentHpFraction: "hf", selectedMoveIds: "m", selectedHitCounts: "hc", targetMovedOverrides: "tm",
  critMoves: "cr", conditionOverrides: "co", moveOptionsBySlot: "mo", singleTargetMoves: "sg",
  allyPlusMinus: "pm", rivalry: "rv", switchedIn: "sw", faintedAllyCount: "fa", boosterEnergy: "be",
  iceFaceIntact: "if", disguiseIntact: "di", slowStartActive: "ss", charged: "ch", flashFireActive: "ff",
  glaiveRush: "gr", electrified: "el", smackedDown: "sd", typeEffects: "te", itemConsumed: "ic",
  speedMultiplier: "sm", typeChangeUsed: "tu", typeChangeType: "tt", commanded: "cm", commandedStages: "cs",
  hp: "h", atk: "A", def: "D", spa: "S", spd: "P", spe: "E",
  format: "fo", weather: "w", terrain: "tr", gravity: "gv", trickRoom: "TR", attackerSide: "as", defenderSide: "ds",
  hitCount: "nh", targetMoved: "mvd", conditionOverride: "cd", hitsReceived: "hr", stockpileCount: "sc",
  beatUpPartyCount: "bu", metronomeUses: "mu", allOut: "ao",
  // My teams
  name: "N", members: "M",
});
const KEY_FOR_CODE = Object.freeze(Object.fromEntries(Object.entries(SHARE_KEY_ALIASES).map(([key, code]) => [code, key])));

// A key that is itself a code (or starts with "~") is written with a "~" in front, so every key
// reads back as written.
function shortKey(key) {
  if (Object.hasOwn(SHARE_KEY_ALIASES, key)) return SHARE_KEY_ALIASES[key];
  return Object.hasOwn(KEY_FOR_CODE, key) || key.startsWith("~") ? `~${key}` : key;
}

function longKey(key) {
  if (key.startsWith("~")) return key.slice(1);
  return Object.hasOwn(KEY_FOR_CODE, key) ? KEY_FOR_CODE[key] : key;
}

function renameKeys(value, rename) {
  if (Array.isArray(value)) return value.map((entry) => renameKeys(entry, rename));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [rename(key), renameKeys(entry, rename)]));
}

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(text) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function compactSharesSupported() {
  return typeof CompressionStream === "function" && typeof DecompressionStream === "function";
}

// The compact text for a payload ("2.…"); falls back to the plain encoding without CompressionStream.
export async function encodeCompactSharePayload(value) {
  if (!compactSharesSupported()) return encodeSharePayload(value);
  const json = new TextEncoder().encode(JSON.stringify(renameKeys(value, shortKey)));
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return COMPACT_PREFIX + bytesToBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()));
}

// Inflates at most `limit` bytes; null past it.
async function inflateLimited(bytes, limit) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

// Either encoding back to the payload, or null when the text isn't a valid share.
export async function decodeAnySharePayload(text) {
  if (typeof text !== "string" || !text.startsWith(COMPACT_PREFIX)) return decodeSharePayload(text);
  const body = text.slice(COMPACT_PREFIX.length);
  if (body.length === 0 || text.length > MAX_SHARE_HASH_LENGTH || !/^[A-Za-z0-9_-]+$/.test(body)) return null;
  if (!compactSharesSupported()) return null;
  try {
    const json = await inflateLimited(base64UrlToBytes(body), MAX_SHARE_JSON_BYTES);
    if (!json) return null;
    return renameKeys(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json)), longKey);
  } catch {
    return null;
  }
}

// The plain encoding (the first links): JSON in unpadded base64url.
export function encodeSharePayload(value) {
  return bytesToBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

export function decodeSharePayload(text) {
  if (typeof text !== "string" || text.length === 0 || text.length > MAX_SHARE_HASH_LENGTH) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(base64UrlToBytes(text)));
  } catch {
    return null;
  }
}

function shareText(hash, key) {
  const text = String(hash ?? "").replace(/^#/, "");
  const prefix = `${key}=`;
  return text.startsWith(prefix) ? text.slice(prefix.length) : null;
}

// Whether the hash is a share for `key` at all (cheap, for hashchange listeners).
export function hasShareHash(hash, key) {
  return Boolean(shareText(hash, key));
}

// "#calc=…" -> the decoded payload for `key` (either encoding), or null when the hash holds no
// valid share.
export async function readShareHash(hash, key) {
  const text = shareText(hash, key);
  if (text === null) return null;
  const payload = await decodeAnySharePayload(text);
  return payload && typeof payload === "object" && payload.v === SHARE_VERSION ? payload : null;
}

// The page URL (no query, no hash) with the share in its hash, compact where the browser can.
export async function shareUrl(href, key, payload) {
  const url = new URL(href);
  url.search = "";
  url.hash = `${key}=${await encodeCompactSharePayload({ v: SHARE_VERSION, ...payload })}`;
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
