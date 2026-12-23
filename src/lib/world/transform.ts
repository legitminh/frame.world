/**
 * Selecting, moving and resizing what is in an object. Every place is in the coordinates of the object it is in, and
 * everything is measured from the selection's pivot: moving takes the pivot somewhere, resizing keeps it where it is.
 */
import { applyMat, pointInPolygon, ROOT, UNIT, type ObjectRecord, type StrokeRecord, type WorldEditor } from 'visual.editor';
import type { Point } from './drags';

export type Item = ObjectRecord | StrokeRecord;
export interface Box { x0: number; y0: number; x1: number; y1: number }
/** Which sides a handle pulls: -1 left or top, 1 right or bottom, 0 neither. */
export type Handle = readonly [-1 | 0 | 1, -1 | 0 | 1];
const CORNERS: readonly Handle[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]], EDGES: readonly Handle[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const SMALLEST = 1e-3;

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

/** The corners of what an item covers, from its own place. */
function extent(editor: WorldEditor, item: Item): Point[] {
  const { store } = editor, object = item.kind === 'object', box = object ? store.bounds(item.id) : store.strokeBox(item), k = object ? item.scale : 1, dx = object ? 0 : item.x, dy = object ? 0 : item.y;
  const x0 = (box.x - dx) * k, y0 = (box.y - dy) * k, x1 = x0 + box.width * k, y1 = y0 + box.height * k;
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}
/** What items cover together, from the pivot. */
export function boxOf(editor: WorldEditor, object: string, items: readonly Item[], pivot: Point): Box {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const item of items) for (const corner of extent(editor, item)) {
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
  if (items.length === 1 && first.kind === 'object') return at;
  const { x0, y0, x1, y1 } = boxOf(editor, object, items, at), middle = away(editor, object, at, [(x0 + x1) / 2, (y0 + y1) / 2]);
  return snap ? snapTo(editor, object, middle) : middle;
}

/** What is entirely inside a loop on the screen, among the strokes and objects of the layer in use. */
export function lassoed(editor: WorldEditor, path: readonly Point[]): string[] {
  const { active, layer, store } = editor;
  if (!layer || path.length < 3) return [];
  const inside = (points: Iterable<Point>, at: Item) => { for (const by of points) { const p = toScreen(editor, active, ...away(editor, active, [at.x, at.y], by)); if (!p.visible || !pointInPolygon(p.x, p.y, path)) return false; } return true; };
  function* along({ points }: StrokeRecord): Iterable<Point> { for (let i = 0; i < points.length; i += 3) yield [points[i], points[i + 1]]; }
  return [...store.strokesOf(layer.id).filter((stroke) => inside(along(stroke), stroke)),
    ...store.shownObjects(active).filter((item) => store.layerFor(item)?.id === layer.id && editor.may(item.id) && inside(extent(editor, item), item))].map((item) => item.id);
}

/** Only strokes can be stretched: an object is as high as it is wide. */
export const stretches = (items: readonly Item[]) => items.every((item) => item.kind === 'stroke');
/** The handles on the screen. A small selection has only its corners, so there is room to take hold of it. */
export function handlesOf(editor: WorldEditor, object: string, box: Box, pivot: Point, stretch: boolean) {
  const place = ([h, v]: Handle) => { const p = toScreen(editor, object, ...away(editor, object, pivot, [h < 0 ? box.x0 : h > 0 ? box.x1 : (box.x0 + box.x1) / 2, v < 0 ? box.y0 : v > 0 ? box.y1 : (box.y0 + box.y1) / 2])); return { handle: [h, v] as Handle, ...p }; };
  const corners = CORNERS.map(place), xs = corners.map((p) => p.x), ys = corners.map((p) => p.y), small = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < 48;
  return { corners, edges: stretch && !small ? EDGES.map(place) : [], small };
}

/** Where everything goes when the pivot moves and what is around it grows by `by`. */
export function placed(editor: WorldEditor, object: string, items: readonly Item[], pivot: Point, to: Point, by: Point): Item[] {
  const globe = onGlobe(editor, object), grow = Math.sqrt(by[0] * by[1]);
  const go = (at: Point): Point => { const [x, y] = relative(editor, object, pivot, at); return away(editor, object, to, [x * by[0], y * by[1]]); };
  return items.map((item) => {
    const [x, y] = go([item.x, item.y]);
    if (item.kind === 'object') return { ...item, x, y, scale: item.scale * grow };
    // Points are whole multiples of the step, which grows along so that none is lost.
    const step = item.step * Math.min(by[0], by[1]), points = item.points.slice(), round = (value: number) => Math.round(value / step) * step;
    if (globe || by[0] !== 1 || by[1] !== 1) for (let i = 0; i < points.length; i += 3) {
      const [u, v] = globe ? relative(editor, object, [x, y], go(away(editor, object, [item.x, item.y], [points[i], points[i + 1]]))) : [points[i] * by[0], points[i + 1] * by[1]];
      points[i] = round(u); points[i + 1] = round(v);
    }
    return { ...item, x, y, step, points, size: item.size * grow };
  });
}

/**
 * How much things grow when a handle is pulled to `at`, from the pivot. With snapping the size becomes a whole number
 * of squares; for one object that is the size of its own square, whatever is drawn beyond it.
 */
export function growth(items: readonly Item[], box: Box, [h, v]: Handle, at: Point, snap: number | undefined): Point {
  const from: Point = [h < 0 ? box.x0 : box.x1, v < 0 ? box.y0 : box.y1], one = items.length === 1 && items[0].kind === 'object' ? items[0].scale * UNIT.width : undefined;
  const fit = (by: number, size: number) => { const next = snap && size > 1e-9 ? Math.max(1, Math.round(by * size / snap)) * snap / size : by; return Math.max(SMALLEST, next); };
  const width = one ?? box.x1 - box.x0, height = one ?? box.y1 - box.y0;
  // A corner keeps the proportions; an edge stretches.
  if (h && v) { const long = from[0] ** 2 + from[1] ** 2, by = fit(long ? (at[0] * from[0] + at[1] * from[1]) / long : 1, Math.max(width, height)); return [by, by]; }
  return h ? [from[0] ? fit(at[0] / from[0], width) : 1, 1] : [1, from[1] ? fit(at[1] / from[1], height) : 1];
}
