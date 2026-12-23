import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorldView } from 'visual.editor/world';
import { describe, measure } from '../src/lib/world/drags';

test('a drag is measured in units of its place', () => {
  const view = new WorldView();
  assert.deepEqual(describe(measure(view, true, [1, 1], [4, -1])), ['manhat: 5', 'distance: 3.61', 'v = (3, -2)']);
  assert.deepEqual(describe(measure(view, false, [0.1, 0.2], [0.3, 0.2])), ['manhat: 0.2', 'distance: 0.20', 'v = (0.2, 0)']);
});
test('on a globe a drag goes along the surface, counted in its squares', () => {
  const view = new WorldView(); view.setGeometry('sphere', 10);
  const to = view.corner(3, 2), { x, y, distance } = measure(view, true, [0, 0], to);
  assert.deepEqual([x, y], [3, 2]); assert.ok(distance > 3 && distance < 4);
  // Across the back, where the world's coordinates jump from one side to the other.
  const far = measure(view, true, [31, 0.3], [-31, 0.3]); assert.ok(far.distance < 1); assert.ok(far.x > 0);
});
