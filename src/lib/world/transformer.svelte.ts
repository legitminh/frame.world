/** The lasso and transform tools: what is selected, and how it has been moved, turned and resized. */
import { ROOT, wrapAngle, type StrokeRecord, type TransformAxis, type WorldEditor, type WorldOp } from 'visual.editor';
import type { Point } from './drags';
import { away, boxOf, gap, growth, grown, handlesOf, lassoed, onLayer, onScreen, pivotOf, placed, relative, single, snapTo, stretches, toScreen, turned, type Box, type Change, type Handle, type Item } from './transform';

export type Grip = Handle | 'pivot' | 'inside';
interface State { items: readonly Item[]; change: Change }
/**
 * A selection since it was taken. Everything is worked out from how it was then, so nothing is lost by turning it many
 * times, horizontal and vertical stay its own, and it can be reset. `states` are what the history can go back to.
 */
interface Session { object: string; ids: string; items: Item[]; pivot: Point; box: Box; /** How far it was turned to begin with. */ angle: number; states: State[]; live?: State }
/** A change being made, by the pointer or by keys: one step of the history at its end. */
interface Edit { session: Session; before: readonly Item[]; from: Change; sent: number; told: boolean }
interface Gesture extends Edit { grip: Grip; start: Point }
/** Others see a big change only when it is done, so that it does not flood them. */
const LIVE_POINTS = 20_000;
/** Pixels around a handle that still take hold of it. */
const REACH = 12;
/** Presses closer together than this (ms) are one step of the history. Longer than a held key waits before it repeats. */
const TOGETHER = 700;

export class Transformer {
  mode = $state<'lasso' | 'transform'>();
  /** What the lasso took. */
  picked = $state.raw<readonly string[]>([]);
  /** The loop being drawn, on the screen. */
  path = $state.raw<readonly Point[]>([]);
  /** What the gesture has done so far, in words. */
  done = $state('');
  /** How far the selection is turned, and whether it can be stretched; as of the last look. */
  angle = $state(0);
  stretch = $state(true);
  private session?: Session;
  private gesture?: Gesture;
  private presses?: Edit;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly editor: WorldEditor, private readonly hooks: {
    /** The object chosen with a click. */ chosen: () => string | undefined;
    /** Show everyone how far objects have moved. */ show: (object: string, from: Point, to: Point, done: boolean) => void }) {}

  /** What the tools act on: what the lasso took, or else the chosen object, or else everything on the layer in use. */
  get target(): { object: string; items: Item[] } | undefined {
    const { editor } = this, { store, active } = editor;
    if (!this.mode || !editor.view.editable) return undefined;
    const picked = this.picked.flatMap((id) => { const item = store.get(id); return item && item.kind !== 'layer' && (item.kind === 'object' ? item.parent === active : store.ownerOf(item) === active) ? [item] : []; });
    if (picked.length) return { object: active, items: picked };
    if (this.mode === 'lasso') return undefined;
    const chosen = store.object(this.hooks.chosen() ?? ''), items = chosen?.parent !== active ? onLayer(editor) : editor.may(chosen.id) && !store.layerFor(chosen)?.locked ? [chosen] : [];
    return items.length ? { object: active, items } : undefined;
  }
  /** The session and its state now. It starts over when something else changed the selection, such as another person. */
  private now(): { session: Session; state: State } | undefined {
    const { target, session } = this;
    if (!target) return undefined;
    const { object, items } = target, ids = items.map((item) => item.id).join(' ');
    if (session?.object === object && session.ids === ids) {
      const state = [session.live, ...session.states.toReversed()].find((state) => state?.items.every((item, index) => item === items[index]));
      if (state) return { session, state };
    }
    return this.start(object, items, pivotOf(this.editor, object, items, this.editor.tools.snap));
  }
  private start(object: string, items: Item[], pivot: Point) {
    const [first] = items, angle = single(items) && first.kind === 'object' ? first.angle ?? 0 : 0, state: State = { items, change: { at: pivot, by: [1, 1], turn: 0 } };
    this.session = { object, ids: items.map((item) => item.id).join(' '), items, pivot, box: boxOf(this.editor, object, items, pivot), angle, states: [state] };
    return { session: this.session, state };
  }
  /** The selection as it is now: its box from its pivot, how far that is turned, and where they are on the screen. */
  look() {
    const now = this.now();
    if (!now) { this.angle = 0; this.stretch = true; return undefined; }
    const { session, state: { items, change } } = now, { object } = session, box = scaled(session.box, change.by), angle = wrapAngle(session.angle + change.turn), pivot = change.at;
    this.angle = angle; this.stretch = stretches(items);
    return { object, items, pivot, box, angle, single: single(items), ...handlesOf(this.editor, object, box, pivot, this.stretch, angle), at: toScreen(this.editor, object, ...pivot) };
  }
  /** What the pointer would take hold of. */
  gripAt(x: number, y: number): Grip | undefined {
    const now = this.look();
    if (!now) return undefined;
    const near = (p: { x: number; y: number; visible: boolean }, reach = REACH) => p.visible && Math.hypot(p.x - x, p.y - y) <= reach;
    const handle = [...now.corners, ...now.edges].find((p) => near(p));
    if (handle) return handle.handle;
    // An object's pivot is its own center, which is where people take hold of it.
    if (!now.single && !now.small && near(now.at, 9)) return 'pivot';
    const at = pointAt(this.editor, now.object, x, y);
    if (!at) return undefined;
    const [u, v] = turned(relative(this.editor, now.object, now.pivot, at), -now.angle), { x0, y0, x1, y1 } = now.box;
    return u >= x0 && u <= x1 && v >= y0 && v <= y1 ? 'inside' : undefined;
  }

  // ---------------------------------------------------------------- lasso
  loop(x: number, y: number) { const last = this.path.at(-1); if (!last || Math.hypot(x - last[0], y - last[1]) >= 2) this.path = [...this.path, [x, y]]; }
  /** Close the loop. Returns how much it took. */
  close() { const { path } = this; this.path = []; this.session = undefined; this.picked = lassoed(this.editor, path); return this.picked.length; }
  /** Let go of the selection. What was done to it stays. */
  clear() { this.cancel(); this.path = []; this.picked = []; this.session = undefined; }
  remove() { const ids = this.target?.items.map((item) => item.id) ?? []; this.clear(); if (ids.length) this.editor.commit(ids.map((del) => ({ del }))); }

  // ---------------------------------------------------------------- with keys and buttons
  /** Turn to an angle, in degrees clockwise. */
  turn(angle: number) { this.press((session, change) => ({ ...change, turn: wrapAngle(angle - session.angle) })); }
  /** Larger by steps, or smaller below 0: whole ones with snapping, or any part of one. */
  size(axis: TransformAxis, steps: number) {
    this.press((session, change) => ({ ...change, by: grown(session.items, session.box, change.by, axis, steps, this.editor.tools.snap ? gap(session.object) : undefined, session.angle + change.turn) }));
  }
  /** Right and down on the screen by steps: from line to line with snapping, or by any part of a tenth of that. */
  shift(right: number, down: number) {
    this.press((session, change) => {
      const { editor } = this, { object } = session, { snap } = editor.tools, step = gap(object) * (snap ? 1 : .1), [x, y] = onScreen(editor, object, change.at, [right * step, down * step], snap);
      const to = away(editor, object, change.at, [x, y]);
      if (!snap) return { ...change, at: to };
      // A pivot off the grid stays as far off it in the other direction.
      const on = snapTo(editor, object, to), plane = object !== ROOT || editor.view.geometry !== 'sphere';
      return { ...change, at: plane ? [Math.abs(x) > 1e-9 ? on[0] : to[0], Math.abs(y) > 1e-9 ? on[1] : to[1]] : on };
    });
  }
  /** Back to how the selection was when it was taken. */
  reset() { this.finish(); this.press((session) => session.states[0].change); this.finish(); }
  private press(next: (session: Session, change: Change) => Change) {
    if (this.gesture) return;
    const now = this.now();
    if (!now) return;
    const { session, state } = now;
    if (this.presses?.session !== session) { this.finish(); this.presses = { session, before: state.items, from: state.change, sent: 0, told: false }; }
    this.put(this.presses!, next(session, state.change)); this.look();
    clearTimeout(this.timer); this.timer = setTimeout(() => this.finish(), TOGETHER);
  }
  /** Presses until now become one step of the history. */
  finish() { const { presses } = this; clearTimeout(this.timer); this.presses = undefined; if (presses) this.commit(presses); }

  // ---------------------------------------------------------------- with the pointer
  begin(grip: Grip, x: number, y: number) {
    this.finish();
    const now = this.now(), start = now && pointAt(this.editor, now.session.object, x, y);
    if (!now || !start) return false;
    this.gesture = { grip, session: now.session, before: now.state.items, from: now.state.change, start, sent: 0, told: false };
    return true;
  }
  move(x: number, y: number) {
    const { gesture, editor } = this, at = gesture && pointAt(editor, gesture.session.object, x, y);
    if (!gesture || !at) return;
    const { grip, session, from, before } = gesture, { object } = session, { snap } = editor.tools, place = (to: Point) => snap ? snapTo(editor, object, to) : to;
    // Measured from where it was taken hold of, so nothing jumps to the pointer.
    const pulled = relative(editor, object, gesture.start, at), to = place(away(editor, object, from.at, pulled));
    if (grip === 'pivot') { this.repivot(gesture, to); this.done = `pivot ${pair(to)}`; return; }
    if (grip === 'inside') {
      this.put(gesture, { ...from, at: to }); this.done = `moved ${pair(relative(editor, object, from.at, to))}`;
      const shown = before.find((item) => item.kind === 'object');
      if (shown) this.hooks.show(shown.id, from.at, to, false);
    } else {
      const box = scaled(session.box, from.by), start: Point = [grip[0] < 0 ? box.x0 : box.x1, grip[1] < 0 ? box.y0 : box.y1], [dx, dy] = turned(pulled, -wrapAngle(session.angle + from.turn));
      const by = growth(before, box, grip, [start[0] + dx, start[1] + dy], snap ? gap(object) : undefined, session.angle + from.turn);
      this.put(gesture, { ...from, by: [from.by[0] * by[0], from.by[1] * by[1]] }); this.done = `size × ${by[0] === by[1] ? short(by[0]) : pair(by)}`;
    }
  }
  /** Put the pivot elsewhere without moving anything. */
  private repivot(gesture: Gesture, to: Point) {
    const { session } = gesture, { object, box } = session, now = this.now();
    if (!now) return;
    // On a globe directions differ from place to place, so there it starts over from how things are now.
    if (object === ROOT && this.editor.view.geometry === 'sphere') { gesture.session = this.start(object, [...now.state.items], to).session; return; }
    const { at, by, turn } = now.state.change, [x, y] = turned([to[0] - at[0], to[1] - at[1]], -turn), dx = x / by[0], dy = y / by[1];
    session.pivot = [session.pivot[0] + dx, session.pivot[1] + dy]; session.box = { x0: box.x0 - dx, y0: box.y0 - dy, x1: box.x1 - dx, y1: box.y1 - dy };
    for (const state of new Set([...session.states, ...session.live ? [session.live] : []])) { const { change } = state, [u, v] = turned([dx * change.by[0], dy * change.by[1]], change.turn); state.change = { ...change, at: [change.at[0] + u, change.at[1] + v] }; }
  }
  /** Changes on the way; they become one step of the history at the end. */
  private put(edit: Edit, change: Change) {
    const { editor } = this, { session } = edit, items = placed(editor, session.object, session.items, session.pivot, change), ops = this.still(items);
    session.live = { items, change }; editor.store.apply(ops);
    const points = items.reduce((sum, item) => sum + (item.kind === 'stroke' ? (item as StrokeRecord).points.length / 3 : 1), 0), now = Date.now();
    if (points <= LIVE_POINTS && now - edit.sent > Math.max(80, items.length * 2)) { edit.sent = now; edit.told = true; editor.onops?.(ops); }
  }
  /** Without what someone else has deleted meanwhile. */
  private still(items: readonly Item[]): WorldOp[] { return items.filter((item) => this.editor.store.get(item.id)).map((put) => ({ put })); }
  private commit({ session, before, told }: Edit) {
    const { editor } = this, { live } = session;
    if (!live) return;
    session.live = undefined;
    const old = this.still(before), after = this.still(live.items);
    editor.store.apply(old);
    if (JSON.stringify(old) !== JSON.stringify(after)) { session.states.push(live); editor.commit(after); }
    else if (told) editor.onops?.(old);
  }
  end() {
    const { gesture } = this; this.gesture = undefined; this.done = '';
    if (!gesture || gesture.grip === 'pivot') return;
    const to = gesture.session.live?.change.at ?? gesture.from.at;
    this.commit(gesture); this.shown(gesture, to);
  }
  /** Give up what the pointer is doing. What keys did stays. */
  cancel() {
    const { gesture, editor } = this; this.finish(); this.gesture = undefined; this.done = ''; this.path = [];
    if (!gesture || gesture.grip === 'pivot') return;
    gesture.session.live = undefined;
    const ops = this.still(gesture.before); editor.store.apply(ops); if (gesture.told) editor.onops?.(ops);
    this.shown(gesture, gesture.from.at);
  }
  private shown({ grip, before, from }: Gesture, to: Point) { const object = before.find((item) => item.kind === 'object'); if (grip === 'inside' && object) this.hooks.show(object.id, from.at, to, true); }
}
const scaled = ({ x0, y0, x1, y1 }: Box, [h, v]: Point): Box => ({ x0: x0 * h, y0: y0 * v, x1: x1 * h, y1: y1 * v });
const pointAt = (editor: WorldEditor, object: string, x: number, y: number): Point | undefined => editor.toLocal(object, x, y);
const short = (value: number) => String(Math.round(value * 100) / 100 + 0);
const pair = ([x, y]: Point) => `(${short(x)}, ${short(y)})`;
