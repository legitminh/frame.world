/**
 * frame.world server. Each world is one Durable Object that holds the world, checks every edit and rolls the dice.
 *
 *   GET /world/CODE   WebSocket to a world. Sockets hibernate, so a quiet world costs nothing.
 *   GET /worlds       Worlds that are listed publicly and have someone in them.
 *
 * A world's code follows from its owner's id, so everyone has exactly one. Guests' worlds are deleted soon after
 * the last person leaves; signed-in owners' worlds are kept.
 */
import { DurableObject } from 'cloudflare:workers';
import { packOp, packRecord, sanitizeOp, sanitizeRecord, WorldStore, type WorldOp, type WorldRecord } from 'visual.editor/world';
import { diceHelp, roll, rollText } from '../../src/lib/world/dice';
import { CHAT_LIMIT, chunks, cleanName, guestUid, isWorldCode, mayApply, mayEdit, userUid, worldCode,
  type AccessRequest, type ChatMessage, type ClientMessage, type Grant, type Member, type Player, type Role, type ServerMessage, type Want, type WorldInfo } from '../../src/lib/world/protocol';

interface Env {
  WORLD: DurableObjectNamespace<World>;
  DIRECTORY: DurableObjectNamespace<Directory>;
  ALLOWED_ORIGINS?: string;
  /** How long a guest's world stays after everyone has left. */
  GUEST_GRACE_SECONDS?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
}

const MAX_PLAYERS = 50;
const MAX_RECORDS = 50_000;
const MAX_LOAD = 30_000_000;
const MAX_MESSAGE = 4_000_000;
const CHAT_KEPT = 200;
/** How long a guest's empty world waits for someone to come back. */
const GUEST_GRACE = 10 * 60;
const isPoint = (at: unknown): at is [number, number] => Array.isArray(at) && at.length === 2 && at.every(Number.isFinite);
const WANTS: readonly Want[] = ['edit', 'object', 'export', 'geometry'];

function allowedOrigin(request: Request, env: Env) {
  const origin = request.headers.get('Origin') ?? '', allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  return !allowed.length ? origin || '*' : allowed.includes(origin) ? origin : undefined;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url), origin = allowedOrigin(request, env);
    if (!origin) return new Response('origin not allowed', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }, code = /^\/world\/(\w+)$/.exec(url.pathname)?.[1];
    if (code) {
      if (!isWorldCode(code)) return new Response('not a world code', { status: 400, headers });
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426, headers });
      return env.WORLD.getByName(code).fetch(request);
    }
    if (url.pathname === '/worlds') return Response.json(await env.DIRECTORY.getByName('global').list(), { headers: { ...headers, 'Cache-Control': 'no-store' } });
    return new Response(url.pathname === '/' ? 'frame.world server' : 'not found', { status: url.pathname === '/' ? 200 : 404, headers });
  }
} satisfies ExportedHandler<Env>;

/** Publicly listed worlds with someone in them. */
export class Directory extends DurableObject<Env> {
  async set(info: WorldInfo) { await this.ctx.storage.put(`w:${info.code}`, info); }
  async remove(code: string) { await this.ctx.storage.delete(`w:${code}`); }
  async list(): Promise<WorldInfo[]> { return [...(await this.ctx.storage.list<WorldInfo>({ prefix: 'w:', limit: 200 })).values()].sort((a, b) => b.players - a.players); }
}

/** Kept on each socket, so it survives hibernation. */
interface Seat { conn: string; uid: string; name: string }
interface Meta { code: string; owner: string; ownerName: string; saved: boolean; isPublic: boolean }

export class World extends DurableObject<Env> {
  private loaded?: WorldStore;
  private uploads = new Map<WebSocket, { records: WorldRecord[]; size: number }>();
  private pace = new Map<WebSocket, { chat: number; ops: number; at: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.tables();
  }
  private tables() {
    this.ctx.storage.sql.exec('create table if not exists records (id text primary key, json text not null)');
    this.ctx.storage.sql.exec('create table if not exists chat (id integer primary key autoincrement, json text not null)');
    this.ctx.storage.sql.exec('create table if not exists kv (key text primary key, json text not null)');
    this.ctx.storage.sql.exec('create table if not exists members (uid text primary key, name text not null, json text not null)');
  }

  // ---------------------------------------------------------------- storage
  private read<T>(key: string): T | undefined { const row = this.ctx.storage.sql.exec<{ json: string }>('select json from kv where key = ?', key).toArray()[0]; return row && JSON.parse(row.json) as T; }
  private write(key: string, value: unknown) { this.ctx.storage.sql.exec('insert or replace into kv (key, json) values (?, ?)', key, JSON.stringify(value)); }
  private get meta() { return this.read<Meta>('meta'); }
  private get requests() { return this.read<AccessRequest[]>('requests') ?? []; }
  private get store() {
    if (!this.loaded) {
      const records: WorldRecord[] = [];
      for (const row of this.ctx.storage.sql.exec<{ json: string }>('select json from records')) { const record = sanitizeRecord(JSON.parse(row.json)); if (record) records.push(record); }
      this.loaded = new WorldStore(records);
    }
    return this.loaded;
  }
  private save(record: WorldRecord) { this.ctx.storage.sql.exec('insert or replace into records (id, json) values (?, ?)', record.id, JSON.stringify(packRecord(record))); }
  private member(uid: string): Member | undefined {
    const row = this.ctx.storage.sql.exec<{ uid: string; name: string; json: string }>('select * from members where uid = ?', uid).toArray()[0];
    return row && { uid: row.uid, name: row.name, grant: JSON.parse(row.json) as Grant };
  }
  private role(uid: string): Role { return this.meta?.owner === uid ? { god: true } : { god: false, ...this.member(uid)?.grant }; }

  // ---------------------------------------------------------------- sockets
  async fetch(_request: Request) {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  private seat(ws: WebSocket) { return ws.deserializeAttachment() as Seat | null; }
  private seated() { return this.ctx.getWebSockets().flatMap((ws) => { const seat = ws.readyState === WebSocket.OPEN ? this.seat(ws) : null; return seat ? [{ ws, seat }] : []; }); }
  private send(ws: WebSocket, message: ServerMessage) { try { ws.send(JSON.stringify(message)); } catch { /* closing */ } }
  private cast(message: ServerMessage, except?: WebSocket) { const text = JSON.stringify(message); for (const { ws } of this.seated()) if (ws !== except) try { ws.send(text); } catch { /* closing */ } }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string' || data.length > MAX_MESSAGE) { ws.close(1009, 'message too large'); return; }
    let message: ClientMessage;
    try { message = JSON.parse(data) as ClientMessage; } catch { return; }
    if (!message || typeof message !== 'object') return;
    if (message.t === 'hello') { await this.hello(ws, message); return; }
    const seat = this.seat(ws);
    if (!seat) return;
    const meta = this.meta;
    if (message.t === 'load') { await this.load(ws, seat, message); return; }
    if (!meta) return;
    switch (message.t) {
      case 'ops': this.edit(ws, seat, message.n, message.ops); break;
      case 'at': if (Number.isFinite(message.x) && Number.isFinite(message.y)) this.cast({ t: 'at', conn: seat.conn, x: message.x, y: message.y }, ws); break;
      case 'drag': {
        const { object, from, to } = message;
        if (typeof object === 'string' && this.store.object(object)?.parent && isPoint(from) && isPoint(to) && mayEdit(this.store, this.role(seat.uid), object)) this.cast({ t: 'drag', conn: seat.conn, object, from, to, done: message.done === true }, ws);
        break;
      }
      case 'chat': this.chat(ws, seat, message.text); break;
      case 'name': await this.rename(ws, seat, message.name); break;
      case 'request': this.ask(ws, seat, message.want, message.object); break;
      case 'grant': if (meta.owner === seat.uid) this.grant(message.uid, message.want, message.object, message.allow === true); break;
      case 'public':
        if (meta.owner !== seat.uid) break;
        this.write('meta', { ...meta, isPublic: message.on === true });
        this.cast({ t: 'public', on: message.on === true });
        await this.publish();
    }
  }

  private async hello(ws: WebSocket, message: Extract<ClientMessage, { t: 'hello' }>) {
    if (this.seat(ws)) return;
    const uid = message.token ? await this.account(message.token) : typeof message.secret === 'string' && message.secret.length >= 20 ? await guestUid(message.secret.slice(0, 100)) : undefined;
    if (!uid) { this.send(ws, { t: 'error', code: 'auth', text: 'your sign-in could not be checked. sign in again.' }); ws.close(4001, 'auth'); return; }
    const meta = this.meta, saved = !!message.token, seat: Seat = { conn: crypto.randomUUID().slice(0, 8), uid, name: cleanName(message.name) };
    if (!meta) {
      const code = await worldCode(uid);
      if (this.ctx.id.name !== undefined ? this.ctx.id.name !== code : !this.ctx.id.equals(this.env.WORLD.idFromName(code))) { this.send(ws, { t: 'error', code: 'missing', text: 'there is no world with that code right now.' }); ws.close(4004, 'missing'); return; }
      ws.serializeAttachment(seat);
      this.send(ws, { t: 'empty', uid, saved });
      return;
    }
    if (this.seated().length >= MAX_PLAYERS) { this.send(ws, { t: 'error', code: 'full', text: 'that world is full.' }); ws.close(4003, 'full'); return; }
    ws.serializeAttachment(seat);
    await this.ctx.storage.deleteAlarm();
    await this.enter(ws, seat);
  }
  /** The public id of a Supabase account, checked with Supabase itself. */
  private async account(token: string) {
    const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = this.env;
    if (!url || !key) return undefined;
    try {
      const response = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: `Bearer ${token}`, apikey: key } });
      if (!response.ok) return undefined;
      const { id } = await response.json() as { id?: string };
      return id ? await userUid(id) : undefined;
    } catch { return undefined; }
  }
  private async enter(ws: WebSocket, seat: Seat) {
    const meta = this.meta!, role = this.role(seat.uid);
    if (role.god && meta.ownerName !== seat.name) this.write('meta', { ...meta, ownerName: seat.name });
    const chat = this.ctx.storage.sql.exec<{ id: number; json: string }>('select * from chat order by id desc limit ?', CHAT_KEPT).toArray().reverse().map((row) => ({ ...JSON.parse(row.json), id: row.id }) as ChatMessage);
    this.send(ws, { t: 'welcome', conn: seat.conn, uid: seat.uid, role, isPublic: meta.isPublic, saved: meta.saved, chat });
    this.sendWorld([ws]);
    if (role.god) this.tellGod();
    this.players();
    await this.publish();
  }
  private sendWorld(sockets: WebSocket[]) {
    const parts = chunks(this.store.all().map(packRecord));
    parts.forEach((records, index) => { for (const ws of sockets) this.send(ws, { t: 'records', records, first: !index, last: index === parts.length - 1 }); });
  }
  private players(leaving?: WebSocket) {
    const owner = this.meta?.owner, players: Player[] = this.seated().filter(({ ws }) => ws !== leaving).map(({ seat }) => ({ ...seat, god: seat.uid === owner }));
    this.cast({ t: 'players', players }, leaving);
    return players.length;
  }
  async webSocketClose(ws: WebSocket) { try { ws.close(); } catch { /* already closed */ } await this.leave(ws); }
  async webSocketError(ws: WebSocket) { await this.leave(ws); }
  private async leave(ws: WebSocket) {
    this.uploads.delete(ws); this.pace.delete(ws);
    const left = this.players(ws);
    await this.publish(left);
    if (!left && this.meta && !this.meta.saved) await this.ctx.storage.setAlarm(Date.now() + (Number(this.env.GUEST_GRACE_SECONDS) || GUEST_GRACE) * 1000);
  }
  async alarm() {
    if (this.seated().length || !this.meta || this.meta.saved) return;
    await this.env.DIRECTORY.getByName('global').remove(this.meta.code);
    await this.ctx.storage.deleteAll();
    this.loaded = undefined; this.tables();
  }
  private async publish(players = this.seated().length) {
    const meta = this.meta;
    if (!meta) return;
    const directory = this.env.DIRECTORY.getByName('global');
    if (meta.isPublic && players) await directory.set({ code: meta.code, name: this.store.root.name, god: meta.ownerName, players }); else await directory.remove(meta.code);
  }

  // ---------------------------------------------------------------- the world
  /** The owner replaces the world. It arrives in parts and takes effect at once with the last. */
  private async load(ws: WebSocket, seat: Seat, message: Extract<ClientMessage, { t: 'load' }>) {
    const meta = this.meta, code = await worldCode(seat.uid);
    if (meta && meta.owner !== seat.uid) return;
    const upload = this.uploads.get(ws) ?? { records: [], size: 0 };
    this.uploads.set(ws, upload);
    if (Array.isArray(message.records)) for (const raw of message.records) { const record = sanitizeRecord(raw); if (record) { upload.records.push(record); upload.size += JSON.stringify(raw).length; } }
    if (upload.records.length > MAX_RECORDS || upload.size > MAX_LOAD) { this.uploads.delete(ws); this.send(ws, { t: 'error', code: 'limit', text: 'that world is too large.' }); return; }
    if (!message.last) return;
    this.uploads.delete(ws);
    this.loaded = new WorldStore(upload.records);
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec('delete from records');
      for (const record of this.loaded!.all()) this.save(record);
      if (!meta) this.write('meta', { code, owner: seat.uid, ownerName: seat.name, saved: seat.uid.startsWith('user-'), isPublic: false } satisfies Meta);
    });
    if (meta) { this.sendWorld(this.seated().map((item) => item.ws)); await this.publish(); }
    else for (const item of this.seated()) if (item.seat.uid === seat.uid) await this.enter(item.ws, item.seat);
  }

  private edit(ws: WebSocket, seat: Seat, n: number, input: unknown[]) {
    if (!Array.isArray(input) || !this.allow(ws, 'ops', input.length)) { ws.close(4008, 'too fast'); return; }
    const role = this.role(seat.uid), { store } = this, name = store.root.name, accepted: WorldOp[] = [], fix: WorldOp[] = [];
    this.ctx.storage.transactionSync(() => {
      for (const raw of input) {
        const op = sanitizeOp(raw);
        if (!op) continue;
        const id = 'put' in op ? op.put.id : op.del, result = mayApply(store, role, op) && (store.size < MAX_RECORDS || 'del' in op || !!store.get(id)) ? store.apply([op]) : undefined;
        if (!result?.done.length) {
          // Tell the sender what is really there, children included: their copy already changed.
          const tree = store.get(id), stack = tree ? [tree] : [];
          if (!tree) { if ('put' in op) fix.push({ del: id }); }
          while (stack.length) { const record = stack.pop()!; fix.push({ put: record }); if ('del' in op) stack.push(...store.childrenOf(record.id)); }
          continue;
        }
        accepted.push(op);
        if ('put' in op) this.save(op.put); else for (const gone of result.inverse) if ('put' in gone) this.ctx.storage.sql.exec('delete from records where id = ?', gone.put.id);
      }
    });
    if (accepted.length) this.cast({ t: 'ops', ops: accepted.map(packOp) }, ws);
    this.send(ws, { t: 'ack', n, fix: fix.map(packOp) });
    if (store.root.name !== name) this.ctx.waitUntil(this.publish());
  }
  /** A budget per second for each socket, saved up for a few seconds. */
  private allow(ws: WebSocket, kind: 'chat' | 'ops', cost: number) {
    const limit = { chat: { rate: 1, most: 8 }, ops: { rate: 1500, most: 12_000 } }, now = Date.now(), pace = this.pace.get(ws) ?? { chat: limit.chat.most, ops: limit.ops.most, at: now }, passed = (now - pace.at) / 1000;
    pace.chat = Math.min(limit.chat.most, pace.chat + passed * limit.chat.rate); pace.ops = Math.min(limit.ops.most, pace.ops + passed * limit.ops.rate); pace.at = now;
    this.pace.set(ws, pace);
    if (pace[kind] < cost) return false;
    pace[kind] -= cost;
    return true;
  }

  // ---------------------------------------------------------------- chat
  private post(message: Omit<ChatMessage, 'id' | 'at'>) {
    const entry = { ...message, at: Date.now() }, { id } = this.ctx.storage.sql.exec<{ id: number }>('insert into chat (json) values (?) returning id', JSON.stringify(entry)).one();
    this.ctx.storage.sql.exec('delete from chat where id <= ?', id - CHAT_KEPT);
    this.cast({ t: 'chat', message: { ...entry, id } });
  }
  private whisper(ws: WebSocket, text: string) { this.send(ws, { t: 'chat', message: { id: 0, uid: '', name: '', text, at: Date.now(), kind: 'note' } }); }
  private chat(ws: WebSocket, seat: Seat, input: unknown) {
    const text = typeof input === 'string' ? input.replace(/\s+/g, ' ').trim().slice(0, CHAT_LIMIT) : '';
    if (!text) return;
    if (!this.allow(ws, 'chat', 1)) { this.whisper(ws, 'slow down a little.'); return; }
    if (text.startsWith('/')) {
      const result = roll(text);
      if (result) this.post({ uid: seat.uid, name: seat.name, text: rollText(result), kind: 'roll' });
      else this.whisper(ws, diceHelp());
      return;
    }
    const lower = text.toLowerCase(), pings = [...new Set(this.seated().filter(({ seat: other }) => lower.includes(`@${other.name.toLowerCase()}`) || lower.includes(`@${other.uid}`)).map(({ seat: other }) => other.uid))];
    this.post({ uid: seat.uid, name: seat.name, text, kind: 'say', ...(pings.length ? { pings } : {}) });
  }
  private async rename(ws: WebSocket, seat: Seat, name: string) {
    const next = { ...seat, name: cleanName(name) };
    if (next.name === seat.name) return;
    ws.serializeAttachment(next);
    const meta = this.meta!;
    if (meta.owner === seat.uid) { this.write('meta', { ...meta, ownerName: next.name }); await this.publish(); }
    this.ctx.storage.sql.exec('update members set name = ? where uid = ?', next.name, seat.uid);
    this.players(); this.tellGod();
  }

  // ---------------------------------------------------------------- permission
  private ask(ws: WebSocket, seat: Seat, want: Want, object?: string) {
    if (!WANTS.includes(want) || (want === 'object' && !this.store.object(object ?? '')) || this.meta?.owner === seat.uid || !this.allow(ws, 'chat', 1)) return;
    const target = want === 'object' ? object : undefined, rest = this.requests.filter((item) => item.uid !== seat.uid || item.want !== want || item.object !== target);
    this.write('requests', [...rest, { uid: seat.uid, name: seat.name, want, ...(target ? { object: target } : {}) }].slice(-100));
    this.tellGod();
    this.whisper(ws, this.seated().some((item) => item.seat.uid === this.meta?.owner) ? 'asked god. you will be told here.' : 'asked god, who is away. the request waits for them.');
  }
  private grant(uid: string, want: Want, object: string | undefined, allow: boolean) {
    if (typeof uid !== 'string' || !WANTS.includes(want) || uid === this.meta?.owner) return;
    const request = this.requests.find((item) => item.uid === uid), known = this.member(uid), name = this.seated().find((item) => item.seat.uid === uid)?.seat.name ?? request?.name ?? known?.name;
    if (!name) return;
    const grant: Grant = { ...known?.grant };
    if (want === 'object') { if (!object || (allow && !this.store.object(object))) return; const others = (grant.objects ?? []).filter((id) => id !== object && this.store.object(id)); grant.objects = allow ? [...others, object] : others; }
    else grant[want] = allow;
    const kept: Grant = { ...(grant.edit ? { edit: true } : {}), ...(grant.export ? { export: true } : {}), ...(grant.geometry ? { geometry: true } : {}), ...(grant.objects?.length ? { objects: grant.objects } : {}) };
    if (Object.keys(kept).length) this.ctx.storage.sql.exec('insert or replace into members (uid, name, json) values (?, ?, ?)', uid, name, JSON.stringify(kept)); else this.ctx.storage.sql.exec('delete from members where uid = ?', uid);
    this.write('requests', this.requests.filter((item) => item.uid !== uid || item.want !== want || item.object !== object));
    const what = want === 'object' ? `edit ${this.store.object(object!)?.name ?? 'an object'}` : { edit: 'edit this world', export: 'export this world', geometry: 'set the geometry' }[want];
    for (const item of this.seated()) if (item.seat.uid === uid) { this.send(item.ws, { t: 'role', role: this.role(uid) }); this.whisper(item.ws, allow ? `god lets you ${what}.` : `god does not let you ${what}.`); }
    this.tellGod();
  }
  private tellGod() {
    const owner = this.meta?.owner, members = this.ctx.storage.sql.exec<{ uid: string; name: string; json: string }>('select * from members').toArray().map((row) => ({ uid: row.uid, name: row.name, grant: JSON.parse(row.json) as Grant }));
    for (const { ws, seat } of this.seated()) if (seat.uid === owner) this.send(ws, { t: 'members', members, requests: this.requests });
  }
}
