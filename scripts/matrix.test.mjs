import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveApl, matrixWeaponRules } from '../src/lib/matrix.js';

test('Matrix adds one APL up to three and respects other APL changes', () => {
  const plus = { delta: 1 }, minus = { delta: -1 };
  assert.equal(effectiveApl(2, [], false), 2);
  assert.equal(effectiveApl(2, [], true), 3);
  assert.equal(effectiveApl(3, [], true), 3);
  assert.equal(effectiveApl(2, [plus], true), 3);
  assert.equal(effectiveApl(3, [plus], true), 4);
  assert.equal(effectiveApl(2, [minus], true), 2);
  assert.equal(effectiveApl(2, [minus, minus], true), 1);
  assert.equal(effectiveApl(2, [minus], false), 1);
});

test('Matrix adds Accurate to each profile without editing or duplicating its rules', () => {
  assert.equal(matrixWeaponRules('', true), 'Accurate 1');
  assert.equal(matrixWeaponRules('Lethal 5+, Stun', true), 'Lethal 5+, Stun, Accurate 1');
  assert.equal(matrixWeaponRules('Prc1, Accurate 1', true), 'Prc1, Accurate 2');
  assert.equal(matrixWeaponRules('Acc2', true), 'Acc2');
  assert.equal(matrixWeaponRules('Prc1', false), 'Prc1');
});
