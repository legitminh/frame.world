import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reroll, roll, rollText, secureIndex, SPECIAL_DICE } from '../src/lib/world/dice';

test('common and special dice, counts and bonuses', () => {
  const last = (count: number) => count - 1;
  assert.equal(rollText(roll('/d20', last)!), 'rolled d20: 20');
  assert.equal(rollText(roll('/2d6+3', last)!), 'rolled 2d6+3: 6 + 6 + 3 = 15');
  assert.equal(rollText(roll('/r4.1', last)!), 'rolled r4.1: 3');
  assert.equal(rollText(roll('/2R8.0 - 1', () => 0)!), 'rolled 2r8.0-1: 0.25 + 0.25 - 1 = -0.5');
  assert.equal(roll('/r100', () => 0)!.total, 0); assert.equal(roll('/r100', last)!.total, 99); assert.equal(SPECIAL_DICE.r100.faces.length, 100);
  for (const bad of ['/d', '/d1', '/d1001', '/0d6', '/r5.0', '/d?', 'd20', '/100d6']) assert.equal(roll(bad), undefined, bad);
});
test('special dice have a mean of 1 and the stated variance', () => {
  for (const [name, variance] of [['r4.0', 0.5], ['r4.1', 1.375], ['r6.0', 2 / 3], ['r8.0', 0.90625]] as const) {
    const { faces } = SPECIAL_DICE[name], mean = faces.reduce((a, b) => a + b) / faces.length;
    assert.equal(mean, 1); assert.ok(Math.abs(faces.reduce((a, b) => a + (b - mean) ** 2, 0) / faces.length - variance) < 1e-9);
  }
});
test('every face comes up', () => { const seen = new Set<number>(); for (let i = 0; i < 2000; i++) seen.add(secureIndex(20)); assert.equal(seen.size, 20); });

test('a tumbling roll shows results its dice could have', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 300; i++) { const text = reroll('rolled 2d6-1: 3 + 4 - 1 = 6'), match = /^rolled 2d6-1: ([1-6]) \+ ([1-6]) - 1 = (\d+)$/.exec(text); assert.ok(match, text); assert.equal(Number(match[1]) + Number(match[2]) - 1, Number(match[3])); seen.add(text); }
  assert.ok(seen.size > 20);
  for (let i = 0; i < 50; i++) assert.match(reroll('rolled r4.1: 3'), /^rolled r4\.1: (0|0\.5|3)$/);
  assert.equal(reroll('something else'), 'something else');
});
