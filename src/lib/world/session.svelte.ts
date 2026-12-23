/**
 * The world on the screen: its records, the people in it and the connection to its server. Edits show at once and
 * are sent; the server puts everyone's in one order and corrects the ones it refuses. Without a server, your own
 * world still works on your own.
 */
import { emptyWorld, packOp, packRecord, parseWorld, sanitizeOp, sanitizeRecord, serializeWorld, WorldStore, type WorldOp, type WorldRecord } from 'visual.editor/world';
import { accessToken, account } from '../account.svelte';
import { displayName, guestSecret, identify, profile } from '../profile.svelte';
import { diceHelp, roll, rollText } from './dice';
import { DRAG_SHOWN, type Drag, type Point } from './drags';
import { CHAT_LIMIT, chunks, isWorldCode, mayEdit, worldCode, type AccessRequest, type ChatMessage, type ClientMessage, type Member, type Player, type Role, type ServerMessage, type Want, type WorldInfo } from './protocol';

const SERVER = (import.meta.env.VITE_WORLD_URL as string | undefined)?.replace(/\/+$/, '') || (import.meta.env.DEV ? 'http://localhost:8788' : '');
/** A guest's world on its way into the account they are signing in to; survives Google's reload. */
const CARRY = 'frame.world:carry';
const RETRY = [500, 1000, 2000, 5000, 10_000];
type Status = 'idle' | 'connecting' | 'live' | 'offline' | 'closed';
const idOf = (op: WorldOp) => 'put' in op ? op.put.id : op.del;

class WorldSession {
  status = $state<Status>('idle');
  /** Why the world is closed or offline. */
  error = $state('');
  code = $state('');
  own = $state(false);
  role = $state.raw<Role>({ god: false });
  players = $state.raw<Player[]>([]);
  chat = $state.raw<ChatMessage[]>([]);
  /** When each roll seen happening came in, so its dice tumble once and the same everywhere it is shown. */
  readonly rolledAt = new WeakMap<ChatMessage, number>();
  private hear(message: ChatMessage) { if (message.kind === 'roll') this.rolledAt.set(message, performance.now()); this.chat = [...this.chat, message].slice(-300); }
  members = $state.raw<Member[]>([]);
  requests = $state.raw<AccessRequest[]>([]);
  isPublic = $state(false);
  saved = $state(false);
  conn = $state('');
  /** Where others are, by connection. */
  places = $state.raw<Record<string, { x: number; y: number }>>({});
  /** Objects being dragged, by anyone, and those let go of too soon to have been seen. */
  drags = $state.raw<Drag[]>([]);
  /** Counts world changes, for views that read the store. */
  version = $state(0);
  /** Set when someone pings this person; the newest message that did. */
  pinged = $state.raw<ChatMessage>();
  readonly store = new WorldStore();
  /** Called when the whole world was replaced. */
  onreplaced?: () => void;

  private socket?: WebSocket;
  private visit = 0;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private n = 0;
  private sent = new Map<number, WorldOp[]>();
  private pending = new Map<string, number>();
  private incoming: WorldRecord[] = [];
  private loading = false;
  /** The world was replaced from a file while there was no connection, so it goes to the server instead of coming from it. */
  private replacing = false;
  /** This visit has never reached the server, and something was drawn. */
  private localOnly = false; private localEdits = false;

  constructor() {
    this.store.on(() => { this.version++; });
    // A socket can take minutes to notice that the network is gone, and need not wait to try again when it is back.
    globalThis.addEventListener?.('offline', () => { const { socket } = this; socket?.onclose?.(new CloseEvent('close')); socket?.close(); });
    globalThis.addEventListener?.('online', () => { if (this.timer && !this.socket && (this.status === 'offline' || this.status === 'connecting')) { clearTimeout(this.timer); this.attempt = 0; void this.connect(); } });
  }
  get serverSet() { return !!SERVER; }
  get inWorld() { return this.status === 'live' || this.status === 'offline'; }
  may(object: string) { return this.inWorld && mayEdit(this.store, this.role, object); }
  get mayExport() { return this.inWorld && (this.role.god || !!this.role.export); }
  get mayShape() { return this.inWorld && (this.role.god || !!this.role.geometry); }

  /** Enter a world by its code, or your own. */
  async enter(code?: string) {
    this.leave();
    const visit = this.visit, uid = await identify(), own = await worldCode(uid);
    if (visit !== this.visit) return;
    this.own = !code || code === own; this.code = this.own ? own : code!; this.error = '';
    if (!isWorldCode(this.code)) { this.fail('that is not a world code.'); return; }
    // If the account has a world already, the server sends that and this is dropped.
    this.store.load((this.own && ((account.id && this.carried()) || (this.kept?.code === this.code && this.kept.records))) || emptyWorld(`${displayName()}'s world`.slice(0, 60))); this.onreplaced?.();
    this.localOnly = true; this.localEdits = false;
    this.status = 'connecting';
    void this.connect();
  }
  private kept?: { code: string; records: WorldRecord[]; only: boolean };
  /** Whether closing the page would lose a world that exists nowhere else. */
  get unsaved() { return this.status === 'offline' ? this.store.version > 2 : this.status === 'idle' && !!this.kept?.only; }
  /** Call before signing in: keeps what a guest made for an account without a world. */
  carry() {
    try { if (this.own && !account.id && this.store.size > 2) sessionStorage.setItem(CARRY, this.exportText()); else sessionStorage.removeItem(CARRY); } catch { /* too large to keep */ }
  }
  private carried() {
    try { const text = sessionStorage.getItem(CARRY); sessionStorage.removeItem(CARRY); return text ? parseWorld(text).records : undefined; } catch { return undefined; }
  }
  leave() {
    // Without a server nobody else has this world, so it is here when its owner comes back from the home screen.
    if (this.own && this.code && this.status !== 'idle') this.kept = { code: this.code, records: this.store.all(), only: this.status === 'offline' && this.store.version > 2 };
    this.visit++; clearTimeout(this.timer);
    this.socket?.close(); this.socket = undefined;
    this.status = 'idle'; this.role = { god: false }; this.players = []; this.chat = []; this.members = []; this.requests = []; this.places = {}; this.drags = []; this.dragged = undefined; this.isPublic = false; this.pinged = undefined;
    this.sent.clear(); this.pending.clear(); this.incoming = []; this.attempt = 0; this.replacing = false; this.loading = false;
  }
  private fail(text: string) { this.visit++; clearTimeout(this.timer); this.status = 'closed'; this.error = text; this.socket?.close(); this.socket = undefined; }
  /** No server: your own world goes on alone, someone else's waits. */
  private alone(text: string) {
    if (this.own) { this.status = 'offline'; this.role = { god: true }; this.players = []; this.places = {}; } else this.status = 'connecting';
    this.drags = this.drags.filter((drag) => !drag.conn);
    this.error = text;
  }

  private async connect() {
    const { visit } = this;
    if (!SERVER) { if (this.own) this.alone(''); else this.fail('this site has no world server, so other worlds cannot be visited.'); return; }
    let token: string | undefined;
    try { token = await accessToken(); } catch { /* signed out */ }
    if (visit !== this.visit) return;
    const socket = this.socket = new WebSocket(`${SERVER.replace(/^http/, 'ws')}/world/${this.code}`);
    // A server that does not answer must not keep anyone from their own world.
    setTimeout(() => { if (socket === this.socket && socket.readyState === WebSocket.CONNECTING) { socket.onclose?.(new CloseEvent('close')); socket.close(); } }, 5000);
    socket.onopen = () => this.send({ t: 'hello', name: displayName(), ...(token ? { token } : { secret: guestSecret() }) });
    socket.onmessage = (event) => { if (socket === this.socket) this.receive(JSON.parse(event.data as string) as ServerMessage); };
    socket.onclose = () => {
      if (socket !== this.socket || visit !== this.visit) return;
      this.loading = false;
      this.socket = undefined;
      this.alone('the world server cannot be reached. trying again.');
      this.timer = setTimeout(() => void this.connect(), RETRY[Math.min(this.attempt++, RETRY.length - 1)]);
    };
  }
  private send(message: ClientMessage) { if (this.socket?.readyState !== WebSocket.OPEN) return false; this.socket.send(JSON.stringify(message)); return true; }

  private receive(message: ServerMessage) {
    switch (message.t) {
      case 'empty': this.saved = message.saved; this.sendWorld(this.store.all()); break;
      case 'welcome':
        if (this.localOnly && this.localEdits && !this.loading && !this.replacing) {
          this.visit++; this.socket?.close(); this.socket = undefined;
          this.alone('the server is back with your saved world. what you see was drawn without it: export it if you want to keep it, then leave and come back.');
          return;
        }
        this.conn = message.conn; this.role = message.role; this.isPublic = message.isPublic; this.saved = message.saved; this.chat = message.chat; this.places = {};
        this.error = ''; this.attempt = 0;
        break;
      case 'records': {
        if (message.first) this.incoming = [];
        for (const raw of message.records) { const record = sanitizeRecord(raw); if (record) this.incoming.push(record); }
        if (!message.last) break;
        const unsent = this.loading ? [] : [...this.sent.values()].flat();
        if (this.replacing && !this.loading) { this.replacing = false; this.incoming = []; this.sent.clear(); this.pending.clear(); this.localOnly = false; this.status = 'live'; this.sendWorld(this.store.all()); break; }
        this.replacing = false;
        this.store.load(this.incoming); this.incoming = []; this.sent.clear(); this.pending.clear();
        this.localOnly = false; this.loading = false; this.status = 'live';
        this.onreplaced?.();
        // Edits made while the connection was down.
        if (unsent.length) { const { done } = this.store.apply(unsent); this.edit(done); }
        break;
      }
      case 'ops': this.accept(message.ops); break;
      case 'ack': {
        for (const op of this.sent.get(message.n) ?? []) { const id = idOf(op), left = (this.pending.get(id) ?? 1) - 1; if (left > 0) this.pending.set(id, left); else this.pending.delete(id); }
        this.sent.delete(message.n);
        this.accept(message.fix);
        break;
      }
      case 'at': this.places = { ...this.places, [message.conn]: { x: message.x, y: message.y } }; break;
      case 'players': this.players = message.players; this.places = Object.fromEntries(Object.entries(this.places).filter(([conn]) => message.players.some((player) => player.conn === conn))); this.drags = this.drags.filter(({ conn }) => !conn || message.players.some((player) => player.conn === conn)); break;
      case 'drag': this.follow(message.conn, message.object, message.from, message.to, message.done); break;
      case 'chat':
        this.hear(message.message);
        if (message.message.pings?.includes(profile.uid) && message.message.uid !== profile.uid) this.pinged = message.message;
        break;
      case 'role': this.role = message.role; break;
      case 'members': this.members = message.members; this.requests = message.requests; break;
      case 'public': this.isPublic = message.on; break;
      case 'error': if (message.code !== 'limit') this.fail(message.text); else { this.loading = false; this.error = message.text; }
    }
  }
  /** Take in others' edits. Records with an edit of ours on its way are left: ours comes later in the server's order. */
  private accept(raw: unknown[]) {
    const ops = raw.map(sanitizeOp).filter((op): op is WorldOp => !!op && !this.pending.has(idOf(op)));
    if (ops.length) this.store.apply(ops);
  }

  /** Send edits that are already in the store. */
  edit(ops: WorldOp[]) {
    if (!ops.length) return;
    // Many at once go in several messages, as each has a largest size.
    if (ops.length > 200) { for (let i = 0; i < ops.length; i += 200) this.edit(ops.slice(i, i + 200)); return; }
    this.localEdits = true;
    if (this.localOnly) return; // The whole world is sent on connecting.
    const n = ++this.n;
    this.sent.set(n, ops);
    for (const op of ops) this.pending.set(idOf(op), (this.pending.get(idOf(op)) ?? 0) + 1);
    this.send({ t: 'ops', n, ops: ops.map(packOp) });
  }
  private sendWorld(records: WorldRecord[]) {
    this.loading = true;
    const parts = chunks(records.map(packRecord));
    parts.forEach((part, index) => this.send({ t: 'load', records: part, last: index === parts.length - 1 }));
  }
  /** Replace your own world, from anywhere: from another world, go home first. */
  async replace(records: WorldRecord[]) {
    if (!this.own) await this.enter();
    this.store.load(records); this.localEdits = true; this.onreplaced?.();
    if (this.status === 'live') { this.sent.clear(); this.pending.clear(); this.sendWorld(records); }
    else this.replacing = true;
  }
  read(text: string) { return parseWorld(text); }
  exportText() { return serializeWorld(this.store); }

  say(text: string) {
    if (this.status !== 'offline') return this.send({ t: 'chat', text });
    // On your own: talk to yourself, and roll here.
    const result = text.startsWith('/') ? roll(text) : undefined, note = text.startsWith('/') && !result;
    this.hear({ id: 0, uid: note ? '' : profile.uid, name: note ? '' : displayName(), text: result ? rollText(result) : note ? diceHelp() : text.slice(0, CHAT_LIMIT), at: Date.now(), kind: result ? 'roll' as const : note ? 'note' as const : 'say' as const });
    return true;
  }
  // ---------------------------------------------------------------- dragging
  private dragId = 0;
  /** Take in the next step of someone's drag; a finished one goes away once it has been seen long enough. */
  private follow(conn: string, object: string, from: Point, to: Point, done: boolean) {
    const now = performance.now(), last = this.drags.find((drag) => drag.conn === conn && !drag.done), parent = this.store.object(object)?.parent ?? last?.parent;
    if (!parent) return;
    const same = last?.object === object ? last : undefined, moved = from[0] !== to[0] || from[1] !== to[1];
    const drag: Drag = { id: same?.id ?? ++this.dragId, conn, uid: conn ? this.players.find((player) => player.conn === conn)?.uid ?? conn : profile.uid, object, parent, from, to, since: same?.since ?? (moved ? now : undefined), done };
    // Someone's next drag takes the place of their last one, so that two labels never cover each other.
    this.drags = [...this.drags.filter((item) => item !== last && (item.conn !== conn || !moved)), drag];
    if (done) setTimeout(() => { this.drags = this.drags.filter((item) => item !== drag); }, moved ? Math.max(0, drag.since! + DRAG_SHOWN - now) : 0);
  }
  private dragged?: { object: string; from: Point; to: Point }; private dragTimer?: ReturnType<typeof setTimeout>;
  /** Show everyone the object this person is dragging: the latest place a few times a second, and always the last one. */
  drag(object: string, from: Point, to: Point, done = false) {
    const last = this.dragged;
    if (!done && last?.object === object && last.from === from && last.to[0] === to[0] && last.to[1] === to[1]) return;
    this.dragged = done ? undefined : { object, from, to };
    this.follow('', object, from, to, done);
    if (done) { clearTimeout(this.dragTimer); this.dragTimer = undefined; this.send({ t: 'drag', object, from, to, done }); return; }
    this.dragTimer ??= setTimeout(() => { this.dragTimer = undefined; if (this.dragged) this.send({ t: 'drag', ...this.dragged, done: false }); }, 80);
  }
  place(x: number, y: number) { this.send({ t: 'at', x, y }); }
  rename() { this.send({ t: 'name', name: displayName() }); }
  ask(want: Want, object?: string) { this.send({ t: 'request', want, ...(object ? { object } : {}) }); }
  grant(uid: string, want: Want, allow: boolean, object?: string) { this.send({ t: 'grant', uid, want, allow, ...(object ? { object } : {}) }); }
  setPublic(on: boolean) { this.send({ t: 'public', on }); }
  async list(): Promise<WorldInfo[]> {
    if (!SERVER) return [];
    const response = await fetch(`${SERVER}/worlds`);
    if (!response.ok) throw new Error('the list of worlds could not be loaded.');
    return response.json() as Promise<WorldInfo[]>;
  }
}
export const session = new WorldSession();
