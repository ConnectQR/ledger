import test from 'node:test';
import assert from 'node:assert/strict';
import { fitSize, MAX_SIDE } from '../js/photos.js';

test('fitSize reduce el lado mayor a 1280 px manteniendo la proporción', () => {
  assert.equal(MAX_SIDE, 1280);
  assert.deepEqual(fitSize(4032, 3024), { width: 1280, height: 960 });
  assert.deepEqual(fitSize(3024, 4032), { width: 960, height: 1280 });
  assert.deepEqual(fitSize(2000, 2000), { width: 1280, height: 1280 });
});

test('fitSize nunca agranda ni devuelve ceros', () => {
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitSize(1280, 10), { width: 1280, height: 10 });
  assert.deepEqual(fitSize(100000, 1), { width: 1280, height: 1 });
  assert.deepEqual(fitSize(0, 0), { width: 1, height: 1 });
});
