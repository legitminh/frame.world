/**
 * Optional sign-in (Google, or a one-time code by email) through Supabase, so a player's name and
 * preferences follow them and their world is kept to other browsers. They belong to the account: signing in replaces this browser's
 * copy with the account's, and signing out wipes them from the browser. Playing never needs an account:
 * without VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY the sign-in UI is hidden and everything stays
 * in this browser only.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { profile } from './profile.svelte';
import { PROFILE_KEY, dataOwner, playerConfig, playerDataReplaced, replacePlayerData, setDataOwner } from './storage';

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;
const SAVE_DELAY = 800;
/** The page to return to after Google sends the player back, since that sign-in leaves the page. */
const REJOIN_KEY = 'frame.world:rejoin';
/** How often to look for preference changes to save while signed in. */
const CHECK_INTERVAL = 5000;

/** Whether this build has a Supabase project to sign in to. */
export const accountsEnabled = !!(URL_ && KEY);

export const account = $state<{ ready: boolean; email?: string; id?: string; error: string }>({ ready: !accountsEnabled, error: '' });

let client: Promise<SupabaseClient> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
/** The account whose data this browser now holds, once loaded; saving waits for it so a failed load overwrites nothing. */
let loadedId: string | undefined;
/** What was last saved to the account, to skip saves that change nothing. */
let lastSaved = '';
let saving: Promise<void> | undefined;
/** Called after a signed-in profile is loaded, so the world can tell others about the new name. */
let onLoaded: () => void = () => {};

function supabase() {
  client ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(URL_!, KEY!, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, storageKey: 'frame.world:auth' } }));
  return client;
}

/** Where Google sends the player back to: this page, wherever the app is served from. */
const returnUrl = () => `${location.origin}${location.pathname}`;

/** Start listening for the signed-in user. Call once when the app starts. */
export async function initAccount(loaded: () => void) {
  if (!accountsEnabled) return;
  onLoaded = loaded;
  const params = new URLSearchParams(location.search);
  const returnError = params.get('error_description') ?? params.get('error');
  try {
    const auth = (await supabase()).auth;
    auth.onAuthStateChange((event, session) => {
      // Supabase holds a lock while this callback runs, so the profile load waits until it returns.
      setTimeout(() => void setUser(session?.user, event === 'SIGNED_IN' || event === 'INITIAL_SESSION'), 0);
    });
    // Resolves after any ?code= from Google has been exchanged for a session.
    await auth.getSession();
    // Preferences are saved in many places (Keyflow's among them), so look for changes rather than hook each one.
    setInterval(() => void saveRemote(), CHECK_INTERVAL);
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void saveRemote(); });
  } catch (error) {
    account.error = message(error);
  } finally {
    account.ready = true;
    if (returnError) account.error = returnError.replaceAll('+', ' ').toLowerCase();
    // Drop the sign-in parameters so a reload or a shared link does not carry them.
    if (params.has('code') || returnError) {
      for (const name of ['code', 'error', 'error_code', 'error_description']) params.delete(name);
      const query = params.toString();
      history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
    }
  }
}

async function setUser(user: User | undefined, load: boolean) {
  const changed = user?.id !== account.id;
  account.id = user?.id;
  account.email = user?.email;
  if (!user) {
    const owned = loadedId || dataOwner();
    loadedId = undefined;
    // Signed out (here, in another tab, or the session ended while away): the account's data leaves with it.
    if (owned) replaceLocal({});
  } else if (changed && load) {
    await loadProfile(user.id);
  }
}

/** Swap this browser's player data for `data` (empty: fresh defaults and a new random name). */
function replaceLocal(data: Record<string, unknown>) {
  clearTimeout(saveTimer);
  replacePlayerData(data);
  setDataOwner(undefined);
  playerDataReplaced();
  onLoaded();
}

/** Use the account's saved profile and preferences if it has them; otherwise save this browser's to it. */
async function loadProfile(id: string) {
  // Data left by another account never reaches this one.
  if (dataOwner() && dataOwner() !== id) replaceLocal({});
  const db = await supabase();
  // `*` so a database without the newer `config` column still loads.
  const { data, error } = await db.from('frame_profiles').select('*').eq('id', id).maybeSingle();
  if (error) { account.error = `could not load your profile: ${error.message}`; return; }
  if (account.id !== id) return;
  if (data) replaceLocal({ ...(data.config ?? {}), [PROFILE_KEY]: JSON.stringify({ name: data.name ?? '' }) });
  setDataOwner(id);
  loadedId = id;
  lastSaved = data ? saved() : '';
  await saveRemote();
}

const saved = () => JSON.stringify({ name: profile.name.trim().slice(0, 24), config: playerConfig() });

async function saveRemote() {
  if (saving) await saving;
  const id = account.id, body = saved();
  if (!id || id !== loadedId || body === lastSaved) return;
  saving = (async () => {
    const { error } = await (await supabase()).from('frame_profiles').upsert({ id, ...JSON.parse(body), updated_at: new Date().toISOString() });
    if (error) account.error = `could not save your profile: ${error.message}`;
    else lastSaved = body;
  })();
  try { await saving; } finally { saving = undefined; }
}

/** Save the profile to the account soon, after the player stops typing. Does nothing when signed out. */
export function syncProfile() {
  if (!account.id) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveRemote(), SAVE_DELAY);
}

/** Sign in with Google, which leaves the page. Pass the page (its hash) to come back to. */
export async function signInWithGoogle(rejoin?: string) {
  account.error = '';
  try { if (rejoin) sessionStorage.setItem(REJOIN_KEY, rejoin); } catch { /* unavailable */ }
  const { error } = await (await supabase()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnUrl() } });
  if (error) { account.error = message(error); takeRejoin(); }
}

/** The page saved before a Google sign-in, once: reading it clears it. */
export function takeRejoin() {
  try { const code = sessionStorage.getItem(REJOIN_KEY) ?? undefined; sessionStorage.removeItem(REJOIN_KEY); return code; } catch { return undefined; }
}

/** Email a one-time sign-in code. Returns whether it was sent. */
export async function sendEmailCode(email: string) {
  account.error = '';
  const { error } = await (await supabase()).auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true, emailRedirectTo: returnUrl() } });
  if (error) account.error = message(error);
  return !error;
}

/** Finish an email sign-in with the code from the email. Returns whether it worked. */
export async function verifyEmailCode(email: string, code: string) {
  account.error = '';
  const { error } = await (await supabase()).auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' });
  if (error) account.error = message(error);
  return !error;
}

export async function signOut() {
  account.error = '';
  clearTimeout(saveTimer);
  // Save the last edits first: once signed out they are wiped from this browser.
  await saveRemote();
  const { error } = await (await supabase()).auth.signOut();
  if (error) account.error = message(error);
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).toLowerCase();

/** Proof of the signed-in account for the world server; undefined for guests. */
export async function accessToken() {
  if (!accountsEnabled) return undefined;
  return (await (await supabase()).auth.getSession()).data.session?.access_token;
}
