import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmInitiative, strategyCp } from '../src/lib/turns.js';

const makeGame = (tp = 1) => ({
  tp, phase: "strategy", askOrder: true, turnOrder: [0, 1],
  sides: [{ cp: 2 }, { cp: 2 }]
});

test('both players gain one in TP1, then the chosen first player gains one and the other gains two', () => {
  const g = makeGame();
  const first = confirmInitiative(g, 1, [0, 1]);
  assert.deepEqual(first.sides.map(s => s.cp), [3, 3]);
  assert.equal(g.sides[0].cp, 2);
  const second = { ...first, askOrder: true, tp: 2 };
  assert.deepEqual(strategyCp(second, [1, 0]), [1, 2]);
  const passed = confirmInitiative(second, 2, [1, 0]);
  assert.deepEqual(passed.sides.map(s => s.cp), [5, 4]);
  assert.deepEqual(passed.turnOrder, [1, 0]);
  assert.equal(passed.turnPos, 0);
});

test('larger games use final order and live balances, skipping anyone sitting out', () => {
  const g = { ...makeGame(3), sides: { 0: { cp: 0 }, 1: { cp: 4 }, 2: { cp: 1 }, 3: { cp: 7 } } };
  const next = confirmInitiative(g, 3, [2, 0, 3]);
  assert.deepEqual(next.sides.map(s => s.cp), [2, 4, 2, 9]);
  assert.deepEqual(next.sides[1], g.sides[1]);
});

test('stale, repeated and invalid confirmations never pay twice', () => {
  const g = makeGame(2);
  for (const order of [[], [1, 1], [2, 1]]) assert.equal(confirmInitiative(g, 2, order), undefined);
  assert.equal(confirmInitiative(g, 1, [1, 0]), undefined);
  assert.equal(confirmInitiative({ ...g, phase: "firefight" }, 2, [0, 1]), undefined);
  const paid = confirmInitiative(g, 2, [1, 0]);
  assert.equal(confirmInitiative(paid, 2, [1, 0]), undefined);
  const reopened = confirmInitiative({ ...paid, askOrder: true }, 2, [0, 1]);
  assert.deepEqual(reopened.sides, paid.sides);
  const undone = { ...paid, sides: g.sides, askOrder: true };
  assert.deepEqual(confirmInitiative(undone, 2, [1, 0]).sides, paid.sides);
});
