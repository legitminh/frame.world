/** Who this person is to others: a public name they choose, and an id that is theirs alone. */
import { GUEST_KEY, onPlayerDataReplaced, PROFILE_KEY as KEY } from './storage';
import { account } from './account.svelte';
import { cleanName, guestUid, userUid } from './world/protocol';

function load() {
  try { const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (typeof saved?.name === 'string') return saved.name as string; } catch { /* unavailable */ }
  return '';
}
/** `name` is empty until one is chosen; `uid` is empty until it has been worked out. */
export const profile = $state({ name: load(), uid: '' });
onPlayerDataReplaced(() => { profile.name = load(); });
export function saveProfile() { try { localStorage.setItem(KEY, JSON.stringify({ name: profile.name })); } catch { /* lasts this visit */ } }
/** The chosen name, or the id: guest-…. */
export const displayName = () => profile.name.trim() ? cleanName(profile.name) : profile.uid || 'guest';

let secret = '';
/** Only this browser knows it; the guest id is made from it. */
export function guestSecret() {
  if (!secret) {
    try { secret = localStorage.getItem(GUEST_KEY) ?? ''; } catch { /* unavailable */ }
    if (secret.length < 20) { secret = crypto.randomUUID() + crypto.randomUUID(); try { localStorage.setItem(GUEST_KEY, secret); } catch { /* lasts this visit */ } }
  }
  return secret;
}
export async function identify() { return profile.uid = account.id ? await userUid(account.id) : await guestUid(guestSecret()); }
/** A steady color for each person. */
export function hue(id: string) { let hash = 0; for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0; return Math.abs(hash) % 360; }
