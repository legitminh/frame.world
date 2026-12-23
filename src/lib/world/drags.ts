/** The arrows of objects being dragged: how far each has come, for everyone to see. */
import { applyMat, type Frame, type WorldView } from 'visual.editor';

export type Point = readonly [number, number];
/** One drag. Its places are in the object's parent, like the object's own. */
export interface Drag { id: number; /** Whose it is; empty for one's own. */ conn: string; uid: string; object: string; parent: string; from: Point; to: Point; /** When it first moved. */ since?: number; done: boolean }
/** However short a drag is, its arrow stays this long. */
export const DRAG_SHOWN = 1000;

/**
 * How far something went, in units of the place it is in. On a globe that is along the surface: counted in its
 * squares between two of their corners, and otherwise right and down of where it started.
 */
export function measure(view: WorldView, onSurface: boolean, from: Point, to: Point) {
  if (!onSurface || view.geometry !== 'sphere') { const x = to[0] - from[0], y = to[1] - from[1]; return { x, y, distance: Math.hypot(x, y) }; }
  const start = { x: from[0], y: from[1] }, [u, v] = view.worldToChart(start, ...to), distance = Math.hypot(u, v);
  const corner = (at: Point) => Math.hypot(...view.worldToChart({ x: at[0], y: at[1] }, ...view.corner(...at))) < 1e-6;
  let x = u, y = v;
  if (corner(from) && corner(to)) view.alongSquares(start, { x: to[0], y: to[1] }, (di, dj) => { x = di; y = dj; return []; });
  return { x, y, distance };
}
const short = (value: number) => String(Math.round(value * 100) / 100 + 0);
export function describe({ x, y, distance }: { x: number; y: number; distance: number }) {
  return [`manhat: ${short(Math.abs(x) + Math.abs(y))}`, `distance: ${distance.toFixed(2)}`, `v = (${short(x)}, ${short(y)})`];
}

/** The arrow's line on the screen, as far as it can be seen; `end` is missing when its point cannot. `frame` is the parent's. */
export function trace(view: WorldView, frame: Frame | undefined, from: Point, to: Point): { line: Point[]; end?: Point } {
  const steps = !frame && view.geometry === 'sphere' ? 32 : 1, start = { x: from[0], y: from[1] }, along = frame ? undefined : view.worldToChart(start, ...to);
  const points = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return along ? view.project(start, along[0] * t, along[1] * t) : view.project(frame!.chart, ...applyMat(frame!.m, from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t));
  });
  const last = points[steps];
  return { line: points.filter((point) => point.visible).map(({ x, y }) => [x, y] as const), ...(last.visible ? { end: [last.x, last.y] as const } : {}) };
}
