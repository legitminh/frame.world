import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layerRecord, ROOT, rootRecord, WorldEditor, WorldStore, WorldView, type ObjectRecord, type StrokeRecord } from 'visual.editor';
import { boxOf, grown, growth, lassoed, onLayer, pivotOf, placed, toScreen, type Item } from '../src/lib/world/transform';

const layer = layerRecord(ROOT), other = layerRecord(ROOT, 'other', 2);
const object = (id: string, x: number, y: number, on = layer.id): ObjectRecord => ({ kind: 'object', id, parent: ROOT, name: id, x, y, scale: 1, layer: on, order: 1 });
const stroke = (id: string, x: number, y: number, points: number[]): StrokeRecord => ({ kind: 'stroke', id, parent: layer.id, order: 1, x, y, step: 1 / 64, points, color: '#000000', size: .1, minSize: 0, sizePressure: false, opacity: 1, pressureGamma: 1, fine: true });
function world(...items: Item[]) {
  const store = new WorldStore([rootRecord(), layer, other, ...items]), view = new WorldView(), editor = new WorldEditor(store, view);
  view.resize(800, 600); view.home(); editor.selectLayer(layer.id);
  return { store, view, editor };
}

test('the lasso takes what is entirely inside it, of its own layer', () => {
  const { editor } = world(object('in', 0, 0), object('half', 2, 0), object('above', 0, 1, other.id), stroke('s', 0, 1, [0, 0, 1, .5, .5, 1]), stroke('out', 0, 1, [0, 0, 1, 9, 0, 1]));
  const loop = ([[-1, -1], [2, -1], [2, 2], [-1, 2]] as const).map(([x, y]) => { const p = toScreen(editor, ROOT, x, y); return [p.x, p.y] as const; });
  assert.deepEqual(lassoed(editor, loop).sort(), ['in', 's']);
});
test('moving and resizing go around the pivot', () => {
  const items = [object('a', 1, 1), stroke('s', 3, 1, [0, 0, 1, 1, 0, 1])], { editor } = world(...items);
  const [a, s] = placed(editor, ROOT, items, [1, 1], { at: [2, 0], by: [2, 2], turn: 0 }) as [ObjectRecord, StrokeRecord];
  assert.deepEqual([a.x, a.y, a.scale, s.x, s.y, s.size], [2, 0, 2, 6, 0, .2]); assert.deepEqual(s.points, [0, 0, 1, 2, 0, 1]);
  // Things on the grid stay on it: the pivot of several is an intersection.
  assert.deepEqual(pivotOf(editor, ROOT, [object('a', 0, 0), object('b', 1, 0)], true).map(Number.isInteger), [true, true]);
  assert.deepEqual(pivotOf(editor, ROOT, [object('a', .3, .4)], true), [.3, .4]);
});
test('a snapped size is a whole number of squares', () => {
  const items = [object('a', 0, 0)], { editor } = world(...items), box = boxOf(editor, ROOT, items, [0, 0]);
  assert.deepEqual(growth(items, box, [1, 1], [1.4, 1.4], 1), [3, 3]); assert.deepEqual(growth(items, box, [1, 1], [.1, .1], 1), [1, 1]);
  const free = growth(items, box, [1, 1], [.7, .7], undefined); assert.ok(Math.abs(free[0] - 1.4) < 1e-9);
  // An edge stretches one way only.
  const line = [stroke('s', 0, 0, [-1, -1, 1, 1, 1, 1])]; assert.deepEqual(growth(line, { x0: -1, y0: -1, x1: 1, y1: 1 }, [1, 0], [2, 0], 1), [2, 1]);
});
test('on a globe a selection keeps its shape wherever it goes', () => {
  const items = [object('a', 0, 0), stroke('s', 1, 0, [0, 0, 1, 1, 0, 1])], { editor, store, view } = world(...items);
  store.apply([{ put: rootRecord({ geometry: 'sphere', radius: 10 }) }]); view.setGeometry('sphere', 10);
  const moved = placed(editor, ROOT, items, [0, 0], { at: [5, -12], by: [1, 1], turn: 0 }) as [ObjectRecord, StrokeRecord], far = view.worldToChart(moved[0], moved[1].x, moved[1].y);
  assert.ok(Math.abs(Math.hypot(...far) - 1) < 1e-6); assert.ok(Math.abs(Math.hypot(moved[1].points[3], moved[1].points[4]) - 1) < .05);
});
test('turning goes around the pivot, after resizing along the selection\'s own directions', () => {
  const items = [stroke('s', 1, 0, [0, 0, 1, 1, 0, 1])], { editor } = world(...items);
  const [s] = placed(editor, ROOT, items, [0, 0], { at: [0, 0], by: [2, 1], turn: 90 }) as [StrokeRecord];
  // Twice as wide, and then its right-hand side is down.
  [s.x - 0, s.y - 2, s.points[3] - 0, s.points[4] - 2].forEach((value) => assert.ok(Math.abs(value) < 1e-9, String(value)));
  const [a] = placed(editor, ROOT, [{ ...object('a', 1, 0), angle: 30 }], [1, 0], { at: [1, 0], by: [1, 1], turn: -30 }) as [ObjectRecord];
  assert.deepEqual([a.x, a.y, 'angle' in a], [1, 0, false]);
  // The box of one turned object is that of its own square.
  const box = boxOf(editor, ROOT, [{ ...object('a', 1, 0), angle: 45 }], [1, 0]); assert.deepEqual(box, { x0: -.5, y0: -.5, x1: .5, y1: .5 });
});
test('a step resizes by whole squares of the upright box, or smoothly', () => {
  const line = [stroke('s', 0, 0, [-1, -1, 1, 1, 1, 1])], box = { x0: -1, y0: -.5, x1: 1, y1: .5 }, close = (a: readonly number[], b: readonly number[]) => a.forEach((value, index) => assert.ok(Math.abs(value - b[index]) < 1e-9, `${a} is ${b}`));
  close(grown(line, box, [1, 1], 'all', 1, 1), [1.5, 1.5]); close(grown(line, box, [1, 1], 'vertical', 1, 1), [1, 2]); close(grown(line, box, [1, 1], 'vertical', -1, 1), [1, 1]);
  close(grown([object('a', 0, 0)], box, [1, 1], 'all', 1, 1), [2, 2]);
  // Without snapping parts of a step add up, and as many back undo them.
  let by: readonly [number, number] = [1, 1]; for (let i = 0; i < 4; i++) by = grown(line, box, by, 'horizontal', .25, undefined); close(by, [1.1, 1]);
  close(grown(line, box, by, 'horizontal', -1, undefined), [1, 1]); for (let i = 0; i < 500; i++) by = grown(line, box, by, 'all', -1, undefined); assert.ok(by[0] > 0 && by[1] > 0);
  // Turned, it is the box around it that is whole: a square of side s at 45° is s√2 wide.
  const [turnedBy] = grown([object('a', 0, 0)], box, [1, 1], 'all', 1, 1, 45); close([turnedBy * Math.SQRT2], [2]);
  close([grown([object('a', 0, 0)], box, [turnedBy, turnedBy], 'all', 1, 1, 45)[0] * Math.SQRT2], [3]);
  close([growth([object('a', 0, 0)], { x0: -.5, y0: -.5, x1: .5, y1: .5 }, [1, 1], [1.4, 1.4], 1, 45)[0] * Math.SQRT2], [4]);
});
test('without a lasso everything on the layer in use is taken, and nothing from a hidden or locked one', () => {
  const { editor, store } = world(object('a', 0, 0), object('b', 2, 0), object('above', 0, 1, other.id), stroke('s', 0, 1, [0, 0, 1, .5, .5, 1]));
  const ids = () => onLayer(editor).map((item) => item.id).sort();
  assert.deepEqual(ids(), ['a', 'b', 's']); editor.may = (id) => id === 'b'; assert.deepEqual(ids(), ['b']); editor.may = () => true;
  editor.selectLayer(other.id); assert.deepEqual(ids(), ['above']); store.apply([{ put: { ...other, locked: true } }]); assert.deepEqual(ids(), []);
});
