/** The lasso and transform tools: what is selected, and the move or resize going on. */
import { ROOT, type StrokeRecord, type WorldEditor, type WorldOp } from 'visual.editor';
import type { Point } from './drags';
import { away, boxOf, gap, growth, handlesOf, lassoed, pivotOf, placed, relative, snapTo, stretches, toScreen, type Box, type Handle, type Item } from './transform';

export type Grip = Handle | 'pivot' | 'inside';
interface Gesture { grip: Grip; object: string; items: Item[]; pivot: Point; box: Box; from: Point; sent: number; told: boolean }
/** Others see a big change only when it is done, so that it does not flood them. */
const LIVE_POINTS = 20_000;
/** Pixels around a handle that still take hold of it. */
const REACH = 12;

export class Transformer {
  mode = $state<'lasso' | 'transform'>();
  /** What the lasso took. */
  picked = $state.raw<readonly string[]>([]);
  /** The loop being drawn, on the screen. */
  path = $state.raw<readonly Point[]>([]);
  /** Where the pivot was put by hand. */
  private pin = $state.raw<Point>();
  private gesture = $state.raw<Gesture>();
  /** What the gesture has done so far, in words. */
  done = $state('');

  constructor(private readonly editor: WorldEditor, private readonly hooks: {
    /** The object chosen with a click. */ chosen: () => string | undefined;
    /** Show everyone how far objects have moved. */ show: (object: string, from: Point, to: Point, done: boolean) => void }) {}

  get busy() { return !!this.gesture; }
  /** What the tools act on: what the lasso took, or else the chosen object, or else the open one, which sits in its parent. */
  get target(): { object: string; items: Item[] } | undefined {
    const { editor } = this, { store, active } = editor;
    if (!this.mode || !editor.view.editable) return undefined;
    const picked = this.picked.flatMap((id) => { const item = store.get(id); return item && item.kind !== 'layer' && (item.kind === 'object' ? item.parent === active : store.ownerOf(item) === active) ? [item] : []; });
    if (picked.length) return { object: active, items: picked };
    if (this.mode === 'lasso') return undefined;
    const chosen = store.object(this.hooks.chosen() ?? ''), one = chosen?.parent === active ? chosen : active === ROOT ? undefined : store.object(active);
    return one?.parent && editor.may(one.id) && !store.layerFor(one)?.locked ? { object: one.parent, items: [one] } : undefined;
  }
  /** The selection as it is now: its box from its pivot, and where both are on the screen. */
  look() {
    const { target, editor } = this;
    if (!target) return undefined;
    const { object, items } = target, pivot = this.pin ?? pivotOf(editor, object, items, editor.tools.snap), box = boxOf(editor, object, items, pivot), stretch = stretches(items), single = items.length === 1 && items[0].kind === 'object';
    return { object, items, pivot, box, single, ...handlesOf(editor, object, box, pivot, stretch), at: toScreen(editor, object, ...pivot) };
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
    const [u, v] = relative(this.editor, now.object, now.pivot, at), { x0, y0, x1, y1 } = now.box;
    return u >= x0 && u <= x1 && v >= y0 && v <= y1 ? 'inside' : undefined;
  }

  // ---------------------------------------------------------------- lasso
  loop(x: number, y: number) { const last = this.path.at(-1); if (!last || Math.hypot(x - last[0], y - last[1]) >= 2) this.path = [...this.path, [x, y]]; }
  /** Close the loop. Returns how much it took. */
  close() { const { path } = this; this.path = []; this.pin = undefined; this.picked = lassoed(this.editor, path); return this.picked.length; }
  clear() { this.cancel(); this.path = []; this.picked = []; this.pin = undefined; }
  /** The pivot goes back to where it is by itself. */
  unpin() { this.pin = undefined; }
  remove() { const ids = this.target?.items.map((item) => item.id) ?? []; this.clear(); if (ids.length) this.editor.commit(ids.map((del) => ({ del }))); }

  // ---------------------------------------------------------------- move and resize
  begin(grip: Grip, x: number, y: number) {
    const now = this.look(), from = now && pointAt(this.editor, now.object, x, y);
    if (!now || !from) return false;
    this.gesture = { grip, object: now.object, items: now.items, pivot: now.pivot, box: now.box, from, sent: 0, told: false };
    return true;
  }
  move(x: number, y: number) {
    const { gesture, editor } = this, at = gesture && pointAt(editor, gesture.object, x, y);
    if (!gesture || !at) return;
    const { grip, object, items, pivot, box } = gesture, { snap } = editor.tools, place = (to: Point) => snap ? snapTo(editor, object, to) : to;
    // Measured from where it was taken hold of, so nothing jumps to the pointer.
    const to = away(editor, object, pivot, relative(editor, object, gesture.from, at));
    if (grip === 'pivot') { this.pin = place(to); this.done = `pivot ${pair(this.pin)}`; return; }
    if (grip === 'inside') {
      const next = place(to), by = relative(editor, object, pivot, next);
      this.put(placed(editor, object, items, pivot, next, [1, 1])); this.pin = next; this.done = `moved ${pair(by)}`;
      const shown = items.find((item) => item.kind === 'object');
      if (shown) this.hooks.show(shown.id, pivot, next, false);
    } else {
      const start: Point = [grip[0] < 0 ? box.x0 : box.x1, grip[1] < 0 ? box.y0 : box.y1], pulled = relative(editor, object, gesture.from, at);
      const by = growth(items, box, grip, [start[0] + pulled[0], start[1] + pulled[1]], snap ? gap(object) : undefined);
      this.put(placed(editor, object, items, pivot, pivot, by)); this.pin = pivot; this.done = `size × ${by[0] === by[1] ? short(by[0]) : pair(by)}`;
    }
  }
  /** Changes made while the pointer is down; they become one step of the history at the end. */
  private put(items: Item[]) {
    const { gesture, editor } = this;
    if (!gesture) return;
    const ops = this.still(items); editor.store.apply(ops);
    const points = items.reduce((sum, item) => sum + (item.kind === 'stroke' ? (item as StrokeRecord).points.length / 3 : 1), 0), now = Date.now();
    if (points <= LIVE_POINTS && now - gesture.sent > Math.max(80, items.length * 2)) { gesture.sent = now; gesture.told = true; editor.onops?.(ops); }
  }
  /** Without what someone else has deleted meanwhile. */
  private still(items: readonly Item[]): WorldOp[] { return items.filter((item) => this.editor.store.get(item.id)).map((put) => ({ put })); }
  end() {
    const { gesture, editor } = this; this.gesture = undefined; this.done = '';
    if (!gesture || gesture.grip === 'pivot') return;
    const { store } = editor, before = this.still(gesture.items), after = before.flatMap((op) => 'put' in op ? [{ put: store.get(op.put.id)! }] : []);
    const changed = after.some(({ put }, index) => { const op = before[index]; return 'put' in op && JSON.stringify(op.put) !== JSON.stringify(put); });
    if (changed) { store.apply(before); editor.commit(after); }
    this.shown(gesture, this.pin ?? gesture.pivot);
    // One object's pivot is its center wherever it goes.
    if (gesture.items.length === 1 && gesture.items[0].kind === 'object') this.pin = undefined;
  }
  cancel() {
    const { gesture, editor } = this; this.gesture = undefined; this.done = ''; this.path = [];
    if (!gesture) return;
    this.pin = gesture.items.length === 1 && gesture.items[0].kind === 'object' ? undefined : gesture.pivot;
    if (gesture.grip === 'pivot') return;
    const ops = this.still(gesture.items); editor.store.apply(ops); if (gesture.told) editor.onops?.(ops);
    this.shown(gesture, gesture.pivot);
  }
  private shown({ grip, items, pivot }: Gesture, to: Point) { const object = items.find((item) => item.kind === 'object'); if (grip === 'inside' && object) this.hooks.show(object.id, pivot, to, true); }
}
const pointAt = (editor: WorldEditor, object: string, x: number, y: number): Point | undefined => editor.toLocal(object, x, y);
const short = (value: number) => String(Math.round(value * 100) / 100 + 0);
const pair = ([x, y]: Point) => `(${short(x)}, ${short(y)})`;
