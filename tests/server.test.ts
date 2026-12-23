/** Talks to a running world server (`pnpm worker:dev`); skipped when there is none. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyWorld, packRecord, layerRecord, ROOT, type WorldRecord } from 'visual.editor/world';
import { guestUid, worldCode, type ServerMessage } from '../src/lib/world/protocol';

const SERVER = process.env.WORLD_URL ?? 'http://localhost:8788';
const up = await fetch(SERVER).then((response) => response.ok, () => false);
type Of<T> = Extract<ServerMessage, { t: T }>;

class Client {
  log: ServerMessage[] = [];
  private waiting: { t: string; when: (message: never) => boolean; done: (message: never) => void }[] = [];
  private constructor(readonly socket: WebSocket) {
    socket.onmessage = (event) => { const message = JSON.parse(event.data as string) as ServerMessage; this.log.push(message); for (const item of [...this.waiting]) if (item.t === message.t && item.when(message as never)) { this.waiting.splice(this.waiting.indexOf(item), 1); item.done(message as never); } };
  }
  static async open(code: string, secret: string, name: string) {
    const socket = new WebSocket(`${SERVER.replace('http', 'ws')}/world/${code}`), client = new Client(socket);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    client.send({ t: 'hello', name, secret });
    return client;
  }
  send(message: unknown) { this.socket.send(JSON.stringify(message)); }
  next<T extends ServerMessage['t']>(t: T, when: (message: Of<T>) => boolean = () => true): Promise<Of<T>> {
    return new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error(`no ${t}: ${JSON.stringify(this.log.slice(-4))}`)), 4000); this.waiting.push({ t, when, done: (message: never) => { clearTimeout(timer); resolve(message); } }); });
  }
}
const secret = () => crypto.randomUUID() + crypto.randomUUID();
const stroke = (id: string, parent: string) => ({ kind: 'stroke', id, parent, order: 1, x: 0, y: 0, step: 0.125, points: 'f0 0 8 8', color: '#ff0000', size: 1 });

test('a world: creation, permission, dice, requests and loading', { skip: !up && 'no world server running' }, async () => {
  const mine = secret(), uid = await guestUid(mine), code = await worldCode(uid), records = emptyWorld('test'), layer = records[1].id;
  const early = await Client.open(code, secret(), 'early');
  assert.equal((await early.next('error')).code, 'missing');

  const god = await Client.open(code, mine, 'zeus');
  assert.equal((await god.next('empty')).uid, uid);
  god.send({ t: 'load', records: records.map(packRecord), last: true });
  assert.equal((await god.next('welcome')).role.god, true);

  const other = secret(), guest = await Client.open(code, other, 'ann'), guestId = await guestUid(other);
  assert.equal((await guest.next('welcome')).role.god, false);
  assert.equal((await guest.next('records')).records.length, 2);

  // Edits without permission are refused and corrected.
  guest.send({ t: 'ops', n: 1, ops: [{ put: stroke('s1', layer) }] });
  assert.deepEqual((await guest.next('ack')).fix, [{ del: 's1' }]);
  guest.send({ t: 'ops', n: 2, ops: [{ del: layer }] });
  assert.equal(((await guest.next('ack')).fix[0] as { put: WorldRecord }).put.id, layer);

  // An object granted to someone can be drawn in and moved, but not reordered or given another parent.
  const object = { kind: 'object', id: 'o1', parent: ROOT, name: 'tree', x: 1, y: 2, scale: 1, order: 2 }, inside = layerRecord('o1');
  const seen = guest.next('ops');
  god.send({ t: 'ops', n: 1, ops: [{ put: object }, { put: inside }] });
  assert.equal((await seen).ops.length, 2);
  const asked = god.next('members', (message) => message.requests.length > 0);
  guest.send({ t: 'request', want: 'object', object: 'o1' });
  assert.deepEqual((await asked).requests[0], { uid: guestId, name: 'ann', want: 'object', object: 'o1' });
  const role = guest.next('role');
  god.send({ t: 'grant', uid: guestId, want: 'object', object: 'o1', allow: true });
  assert.deepEqual((await role).role.objects, ['o1']);
  guest.send({ t: 'ops', n: 3, ops: [{ put: stroke('s2', inside.id) }, { put: { ...object, name: 'oak' } }, { put: { ...object, name: 'oak', x: 50 } }, { put: stroke('s3', layer) }, { put: { ...object, name: 'oak', x: 50, order: 9 } }] });
  const { fix } = await guest.next('ack', (message) => message.n === 3);
  assert.equal(fix.length, 2); assert.deepEqual(fix[0], { del: 's3' });
  { const { put } = fix[1] as { put: typeof object }; assert.equal(put.x, 50); assert.equal(put.name, 'oak'); assert.equal(put.order, 2); }
  guest.send({ t: 'ops', n: 4, ops: [{ put: { ...packRecord(records[0]), geometry: 'sphere' } }] });
  assert.equal((await guest.next('ack', (message) => message.n === 4)).fix.length, 1, 'geometry needs its own permission');

  // Everyone sees a drag, but only of an object that person may move.
  const dragged = god.next('drag');
  guest.send({ t: 'drag', object: ROOT, from: [0, 0], to: [1, 1], done: false });
  guest.send({ t: 'drag', object: 'o1', from: [0, 'x'], to: [1, 1], done: false });
  guest.send({ t: 'drag', object: 'o1', from: [50, 2], to: [53, 4], done: true });
  { const { conn: _, ...rest } = await dragged; assert.deepEqual(rest, { t: 'drag', object: 'o1', from: [50, 2], to: [53, 4], done: true }); }

  // Chat, pings and dice.
  const ping = god.next('chat');
  guest.send({ t: 'chat', text: 'hi @Zeus' });
  assert.deepEqual((await ping).message.pings, [uid]);
  const rolled = god.next('chat', ({ message }) => message.kind === 'roll');
  guest.send({ t: 'chat', text: '/2d6+1' });
  assert.match((await rolled).message.text, /^rolled 2d6\+1: \d \+ \d \+ 1 = \d+$/);
  const help = guest.next('chat', ({ message }) => message.kind === 'note' && message.text.startsWith('dice:'));
  guest.send({ t: 'chat', text: '/d?' }); await help;

  // The list, and god replacing the world for everyone.
  god.send({ t: 'public', on: true }); await guest.next('public');
  await new Promise((resolve) => setTimeout(resolve, 200));
  const listed = await (await fetch(`${SERVER}/worlds`)).json() as { code: string; players: number }[];
  assert.equal(listed.find((item) => item.code === code)?.players, 2);
  guest.send({ t: 'load', records: [], last: true });
  const fresh = guest.next('records', (message) => (message.records[0] as { name?: string }).name === 'second');
  god.send({ t: 'load', records: emptyWorld('second').map(packRecord), last: true }); await fresh;

  // Coming back finds the same world and god.
  god.socket.close(); await guest.next('players', (message) => message.players.length === 1);
  const again = await Client.open(code, mine, 'zeus');
  assert.equal((await again.next('welcome')).role.god, true);
  assert.equal(((await again.next('records')).records[0] as { name: string }).name, 'second');
  again.socket.close(); guest.socket.close();
});

const GRACE = Number(process.env.GUEST_GRACE_SECONDS);
test('a guest\'s world is deleted after everyone leaves, but not while someone may come back', { skip: !(up && GRACE) && 'needs a server started with a short GUEST_GRACE_SECONDS, and the same variable here' }, async () => {
  const mine = secret(), code = await worldCode(await guestUid(mine)), god = await Client.open(code, mine, 'zeus');
  await god.next('empty'); god.send({ t: 'load', records: emptyWorld('brief').map(packRecord), last: true }); await god.next('welcome');
  god.socket.close(); await new Promise((done) => setTimeout(done, GRACE * 300));
  const back = await Client.open(code, mine, 'zeus'); await back.next('welcome');
  await new Promise((done) => setTimeout(done, GRACE * 1500)); // Coming back stopped the clock.
  const visitor = await Client.open(code, secret(), 'ann'); await visitor.next('welcome');
  visitor.socket.close(); back.socket.close(); await new Promise((done) => setTimeout(done, GRACE * 1000 + 1500));
  const late = await Client.open(code, secret(), 'late'); assert.equal((await late.next('error')).code, 'missing');
  const again = await Client.open(code, mine, 'zeus'); await again.next('empty');
  late.socket.close(); again.socket.close();
});
