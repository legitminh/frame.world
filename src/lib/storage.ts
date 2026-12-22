/**
 * Everything a player sets up in this browser (name, keys, tools, theme and the other preferences) lives in localStorage under the keys `isPlayerKey` matches. While signed in it belongs to that
 * account: it is copied to the account and replaced by the account's copy on sign-in, and wiped on sign-out.
 */

export const PROFILE_KEY = 'frame.world:profile';
/** The id of the account the player data in this browser belongs to; absent while it belongs to no one. */
/** What proves this browser is its guest; it never moves to an account. */
export const GUEST_KEY = 'frame.world:guest';
const OWNER_KEY = 'frame.world:account';

/** Supabase keeps its session under `frame.world:auth…`; that is not player data. */
const isPlayerKey = (key: string) => key !== OWNER_KEY && !key.startsWith('frame.world:auth') && key !== GUEST_KEY
  && (key.startsWith('frame.world:') || key === 'brush-color-schema');

function playerKeys() {
  const keys: string[] = [];
  try { for (let index = 0; index < localStorage.length; index++) { const key = localStorage.key(index); if (key && isPlayerKey(key)) keys.push(key); } }
  catch { /* unavailable */ }
  return keys;
}

/** Every saved preference except the profile (the account keeps that in its own columns). */
export function playerConfig(): Record<string, string> {
  const config: Record<string, string> = {};
  for (const key of playerKeys()) if (key !== PROFILE_KEY) { try { const value = localStorage.getItem(key); if (value !== null) config[key] = value; } catch { /* unavailable */ } }
  return config;
}

/** Wipe this browser's player data, then save `data` (an account's) in its place. */
export function replacePlayerData(data: Record<string, unknown> = {}) {
  try {
    for (const key of playerKeys()) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(data)) if (isPlayerKey(key) && typeof value === 'string') localStorage.setItem(key, value);
  } catch { /* unavailable */ }
}

export function dataOwner() {
  try { return localStorage.getItem(OWNER_KEY) ?? undefined; } catch { return undefined; }
}
export function setDataOwner(id: string | undefined) {
  try { if (id) localStorage.setItem(OWNER_KEY, id); else localStorage.removeItem(OWNER_KEY); } catch { /* unavailable */ }
}

const listeners = new Set<() => void>();
/** Run `listener` whenever the player data is replaced, so state read once at startup can read it again. */
export function onPlayerDataReplaced(listener: () => void) { listeners.add(listener); }
export function playerDataReplaced() { for (const listener of listeners) listener(); }
