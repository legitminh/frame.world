/** What the page and the world server say to each other, and who may do what. Used by both. */
import { ROOT, type ObjectRecord, type WorldOp, type WorldRecord, type WorldStore } from 'visual.editor/world';

export type Want = 'edit' | 'object' | 'export' | 'geometry';
/** What god has allowed someone. `objects` may be edited, with everything inside them. */
export interface Grant { edit?: boolean; export?: boolean; geometry?: boolean; objects?: string[] }
export interface Role extends Grant { god: boolean }
export interface Player { conn: string; uid: string; name: string; god: boolean }
export interface AccessRequest { uid: string; name: string; want: Want; object?: string }
export interface ChatMessage { id: number; uid: string; name: string; text: string; at: number; kind: 'say' | 'roll' | 'note'; pings?: string[] }
export interface Member { uid: string; name: string; grant: Grant }
export interface WorldInfo { code: string; name: string; god: string; players: number }

export type ClientMessage =
  | { t: 'hello'; name: string; secret?: string; token?: string }
  | { t: 'load'; records: unknown[]; last: boolean }
  | { t: 'ops'; n: number; ops: unknown[] }
  | { t: 'at'; x: number; y: number }
  /** An object is being dragged, from where to where in its parent; `done` when it was let go. */
  | { t: 'drag'; object: string; from: readonly [number, number]; to: readonly [number, number]; done: boolean }
  | { t: 'chat'; text: string }
  | { t: 'name'; name: string }
  | { t: 'request'; want: Want; object?: string }
  | { t: 'grant'; uid: string; want: Want; object?: string; allow: boolean }
  | { t: 'public'; on: boolean };
export type ServerMessage =
  | { t: 'welcome'; conn: string; uid: string; role: Role; isPublic: boolean; saved: boolean; chat: ChatMessage[] }
  /** The world's owner is here, but there is no world yet: send one with `load`. */
  | { t: 'empty'; uid: string; saved: boolean }
  | { t: 'records'; records: unknown[]; first: boolean; last: boolean }
  | { t: 'ops'; ops: unknown[] }
  | { t: 'ack'; n: number; fix: unknown[] }
  | { t: 'at'; conn: string; x: number; y: number }
  | { t: 'drag'; conn: string; object: string; from: readonly [number, number]; to: readonly [number, number]; done: boolean }
  | { t: 'players'; players: Player[] }
  | { t: 'chat'; message: ChatMessage }
  | { t: 'role'; role: Role }
  | { t: 'members'; members: Member[]; requests: AccessRequest[] }
  | { t: 'public'; on: boolean }
  | { t: 'error'; code: 'missing' | 'auth' | 'full' | 'limit' | 'refused'; text: string };

export const NAME_LIMIT = 24;
export const CHAT_LIMIT = 500;
export const cleanName = (name: unknown) => (typeof name === 'string' ? name : '').replace(/[\u0000-\u001f@]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT) || 'someone';

const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
async function digest(text: string, length: number) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes.slice(0, length)].map((byte) => ALPHABET[byte % ALPHABET.length]).join('');
}
/** Public ids. A guest's comes from a secret only their browser has, so nobody else can take it. */
export const guestUid = async (secret: string) => `guest-${await digest(`frame.world guest ${secret}`, 10)}`;
export const userUid = async (accountId: string) => `user-${await digest(`frame.world user ${accountId}`, 10)}`;
/** Everyone has one world at a time, so its code follows from who they are. */
export const worldCode = (uid: string) => digest(`frame.world world ${uid}`, 8);
export const isWorldCode = (code: string) => /^[2-9a-hjkmnp-z]{8}$/.test(code);

// ------------------------------------------------------------------ permission
/** Whether an object's contents may be changed: granted for the world, or for it or anything around it. */
export function mayEdit(store: WorldStore, role: Role, object: string) {
  if (role.god || role.edit) return true;
  return !!role.objects?.length && store.pathOf(object).some((item) => item.id !== ROOT && role.objects!.includes(item.id));
}
const staysIn = (a: ObjectRecord, b: ObjectRecord) => a.parent === b.parent && a.layer === b.layer && a.order === b.order;
/** Whether a role may put this record where it says, over what is there now. */
function mayPut(store: WorldStore, role: Role, record: WorldRecord, old: WorldRecord | undefined): boolean {
  if (record.kind === 'object') {
    const before = old?.kind === 'object' ? old : undefined;
    if (record.id === ROOT) {
      const shape = !before || before.geometry !== record.geometry || before.radius !== record.radius, rest = !before || before.name !== record.name || before.stats !== record.stats || before.background !== record.background;
      return (!shape || role.god || !!role.geometry) && (!rest || mayEdit(store, role, ROOT));
    }
    // Whoever may edit an object may also move it within its parent. Its layer and order there, and leaving for another parent, belong to the parents.
    if (before && staysIn(before, record)) return mayEdit(store, role, record.id);
    return mayEdit(store, role, record.parent!) && (!before || mayEdit(store, role, before.parent!));
  }
  const owner = (item: WorldRecord) => store.ownerOf(item), next = owner(record), last = old && owner(old);
  return !!next && mayEdit(store, role, next) && (!last || mayEdit(store, role, last));
}
export function mayApply(store: WorldStore, role: Role, op: WorldOp) {
  if (role.god) return true;
  if ('put' in op) return mayPut(store, role, op.put, store.get(op.put.id));
  const record = store.get(op.del);
  if (!record) return true;
  const owner = record.kind === 'object' ? record.parent : store.ownerOf(record);
  return !!owner && mayEdit(store, role, owner);
}
/** Split packed records into messages of a safe size. */
export function chunks<T>(items: T[], limit = 200_000): T[][] {
  const out: T[][] = [[]];
  let size = 0;
  for (const item of items) { const length = JSON.stringify(item).length; if (size + length > limit && out.at(-1)!.length) { out.push([]); size = 0; } out.at(-1)!.push(item); size += length; }
  return out;
}
