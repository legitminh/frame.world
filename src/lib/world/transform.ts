/**
 * Selecting, moving, turning and resizing what is in an object. Every place is in the coordinates of the object it is in, and
 * everything is measured from the selection's pivot: moving takes the pivot somewhere, turning and resizing keep it
 * where it is.
 */
import { applyMat, fitScale, pointInPolygon, ROOT, stepScale, turnedTo, UNIT, wrapAngle, type ObjectRecord, type StrokeRecord, type TransformAxis, type WorldEditor } from 'visual.editor';
import type { Point } from './drags';

export type Item = ObjectRecord | StrokeRecord;
export interface Box { x0: number; y0: number; x1: number; y1: number }
/** Which sides a handle pulls: -1 left or top, 1 right or bottom, 0 neither. */
export type Handle = readonly [-1 | 0 | 1, -1 | 0 | 1];
const CORNERS: readonly Handle[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]], EDGES: readonly Handle[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const SMALLEST = 1e-3;
/** How a selection has changed since it was taken: where its pivot is, how much it grew along its own two directions, and then how far it was turned (degrees clockwise). */
export interface Change { at: Point; by: Point; turn: number }

export function turned([x, y]: Point, degrees: number): Point {
  if (!degrees) return [x, y];
  const turn = degrees * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  return [x * cos - y * sin, x * sin + y * cos];
}

/** A place in `object`, on the screen. */
export function toScreen(editor: WorldEditor, object: string, x: number, y: number) {
  const frame = editor.frameOf(object);
  return frame ? editor.view.project(frame.chart, ...applyMat(frame.m, x, y)) : editor.view.project({ x, y }, 0, 0);
}
const onGlobe = (editor: WorldEditor, object: string) => object === ROOT && editor.view.geometry === 'sphere';
/** How far `to` is from `from`, right and down; on a globe, along its surface. */
export const relative = (editor: WorldEditor, object: string, from: Point, to: Point): Point =>
  onGlobe(editor, object) ? editor.view.worldToChart({ x: from[0], y: from[1] }, to[0], to[1]) : [to[0] - from[0], to[1] - from[1]];
/** The place that far from `from`. */
export const away = (editor: WorldEditor, object: string, from: Point, by: Point): Point =>
  onGlobe(editor, object) ? editor.view.fromChart({ x: from[0], y: from[1] }, by[0], by[1]) : [from[0] + by[0], from[1] + by[1]];
/** The space between grid lines in an object. */
export const gap = (object: string) => object === ROOT ? 1 : 0.1;
export function snapTo(editor: WorldEditor, object: string, [x, y]: Point): Point {
  if (onGlobe(editor, object)) return editor.view.corner(x, y);
  const lines = Math.round(1 / gap(object)), to = (value: number) => Math.round(value * lines) / lines + 0;
  return [to(x), to(y)];
}

/** The corners of what an item covers, from its own place; `upright` as if it was not turned. */
function extent(editor: WorldEditor, item: Item, upright = false): Point[] {
  const { store } = editor, object = item.kind === 'object', box = object ? store.bounds(item.id) : store.strokeBox(item), k = object ? item.scale : 1, dx = object ? 0 : item.x, dy = object ? 0 : item.y;
  const x0 = (box.x - dx) * k, y0 = (box.y - dy) * k, x1 = x0 + box.width * k, y1 = y0 + box.height * k;
  return ([[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Point[]).map((corner) => turned(corner, object && !upright ? item.angle ?? 0 : 0));
}
/** What items cover together, from the pivot. One object's box is turned as it is, so it is measured upright. */
export function boxOf(editor: WorldEditor, object: string, items: readonly Item[], pivot: Point): Box {
  const upright = single(items);
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const item of items) for (const corner of extent(editor, item, upright)) {
    const [x, y] = relative(editor, object, pivot, away(editor, object, [item.x, item.y], corner));
    box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y);
  }
  return box;
}
/**
 * One object turns around its own center. Several things have theirs in their middle; with snapping it is the
 * intersection nearest to that, so whatever was on the grid stays on it.
 */
export function pivotOf(editor: WorldEditor, object: string, items: readonly Item[], snap: boolean): Point {
  const [first] = items, at: Point = [first.x, first.y];
  if (single(items)) return at;
  const { x0, y0, x1, y1 } = boxOf(editor, object, items, at), middle = away(editor, object, at, [(x0 + x1) / 2, (y0 + y1) / 2]);
  return snap ? snapTo(editor, object, middle) : middle;
}

/** Everything on the layer in use that this person may change. An object without layers has only objects in it. */
export function onLayer(editor: WorldEditor): Item[] {
  const { active, layer, store } = editor;
  if (layer && (!layer.visible || layer.locked)) return [];
  return [...layer && editor.may(active) ? store.strokesOf(layer.id) : [], ...store.shownObjects(active).filter((item) => store.layerFor(item)?.id === layer?.id && editor.may(item.id))];
}
/** What is entirely inside a loop on the screen, among the strokes and objects of the layer in use. */
export function lassoed(editor: WorldEditor, path: readonly Point[]): string[] {
  const { active } = editor;
  if (path.length < 3) return [];
  const inside = (points: Iterable<Point>, at: Item) => { for (const by of points) { const p = toScreen(editor, active, ...away(editor, active, [at.x, at.y], by)); if (!p.visible || !pointInPolygon(p.x, p.y, path)) return false; } return true; };
  function* along({ points }: StrokeRecord): Iterable<Point> { for (let i = 0; i < points.length; i += 3) yield [points[i], points[i + 1]]; }
  return onLayer(editor).filter((item) => inside(item.kind === 'stroke' ? along(item) : extent(editor, item), item)).map((item) => item.id);
}

/** One object, which turns and grows around its own center. */
export const single = (items: readonly Item[]) => items.length === 1 && items[0].kind === 'object';
/** Only strokes can be stretched: an object is as high as it is wide. */
export const stretches = (items: readonly Item[]) => items.every((item) => item.kind === 'stroke');
/** The direction in `object` that is right (1, 0) or down (0, 1) on the screen, around a place: objects can be turned. With `straight`, along its own lines. */
export function onScreen(editor: WorldEditor, object: string, at: Point, by: Point, straight: boolean): Point {
  const a = toScreen(editor, object, ...at), b = toScreen(editor, object, ...away(editor, object, at, [.01, 0])), angle = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  return turned(by, -(straight ? Math.round(angle / 90) * 90 : angle));
}
/** The handles on the screen. A small selection has only its corners, so there is room to take hold of it. */
export function handlesOf(editor: WorldEditor, object: string, box: Box, pivot: Point, stretch: boolean, angle = 0) {
  const place = ([h, v]: Handle) => { const p = toScreen(editor, object, ...away(editor, object, pivot, turned([h < 0 ? box.x0 : h > 0 ? box.x1 : (box.x0 + box.x1) / 2, v < 0 ? box.y0 : v > 0 ? box.y1 : (box.y0 + box.y1) / 2], angle))); return { handle: [h, v] as Handle, ...p }; };
  const corners = CORNERS.map(place), xs = corners.map((p) => p.x), ys = corners.map((p) => p.y), small = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 48;
  return { corners, edges: stretch && !small ? EDGES.map(place) : [], small };
}

/** Where everything goes from around `pivot` with a change. */
export function placed(editor: WorldEditor, object: string, items: readonly Item[], pivot: Point, { at: to, by, turn }: Change): Item[] {
  const globe = onGlobe(editor, object), grow = Math.sqrt(by[0] * by[1]);
  const go = (at: Point): Point => { const [x, y] = relative(editor, object, pivot, at); return away(editor, object, to, turned([x * by[0], y * by[1]], turn)); };
  return items.map((item) => {
    const [x, y] = go([item.x, item.y]);
    if (item.kind === 'object') return { ...turnedTo(item, (item.angle ?? 0) + turn), x, y, scale: item.scale * grow };
    // Points are whole multiples of the step, which grows along so that none is lost.
    const step = item.step * Math.min(by[0], by[1]), points = item.points.slice(), round = (value: number) => Math.round(value / step) * step;
    if (globe || turn || by[0] !== 1 || by[1] !== 1) for (let i = 0; i < points.length; i += 3) {
      const [u, v] = globe ? relative(editor, object, [x, y], go(away(editor, object, [item.x, item.y], [points[i], points[i + 1]]))) : turned([points[i] * by[0], points[i + 1] * by[1]], turn);
      points[i] = round(u); points[i + 1] = round(v);
    }
    // A flat tip turns along.
    return { ...item, x, y, step, points, size: item.size * grow, ...(turn && item.tip ? { tip: { ...item.tip, angle: wrapAngle(item.tip.angle + turn) } } : {}) };
  });
}

/** One object's size is that of its own square, whatever is drawn beyond it. */
function sizeOf(items: readonly Item[], box: Box): Point {
  const one = single(items) ? (items[0] as ObjectRecord).scale * UNIT.width : undefined;
  return one ? [one, one] : [box.x1 - box.x0, box.y1 - box.y0];
}
/**
 * How much things grow when a handle is pulled to `at`, from the pivot. With snapping the upright box around them, turned
 * by `angle`, becomes a whole number of squares.
 */
export function growth(items: readonly Item[], box: Box, [h, v]: Handle, at: Point, snap: number | undefined, angle = 0): Point {
  const from: Point = [h < 0 ? box.x0 : box.x1, v < 0 ? box.y0 : box.y1], now = sizeOf(items, box);
  const fit = (by: number, axis: TransformAxis) => Math.max(SMALLEST, snap ? fitScale(now, angle, axis, by, snap) : by);
  // A corner keeps the proportions; an edge stretches.
  if (h && v) { const long = from[0] ** 2 + from[1] ** 2, by = fit(long ? (at[0] * from[0] + at[1] * from[1]) / long : 1, 'all'); return [by, by]; }
  return h ? [from[0] ? fit(at[0] / from[0], 'horizontal') : 1, 1] : [1, from[1] ? fit(at[1] / from[1], 'vertical') : 1];
}
/**
 * How much things have grown after more steps, up or down (below 0): smoothly, or with snapping until the upright box
 * around them, turned by `angle`, is the next whole number of squares.
 */
export function grown(items: readonly Item[], box: Box, by: Point, axis: TransformAxis, steps: number, snap: number | undefined, angle = 0): Point {
  const was = sizeOf(items, box), now: Point = [was[0] * by[0], was[1] * by[1]], more = stepScale(now, angle, axis, steps, snap), next: Point = [axis === 'vertical' ? by[0] : by[0] * more, axis === 'horizontal' ? by[1] : by[1] * more];
  // Never away to nothing.
  return steps < 0 && Math.min(...next) < SMALLEST ? by : next;
}
